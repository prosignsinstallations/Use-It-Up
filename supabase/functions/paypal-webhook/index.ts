// Use It Up V13: verified, subscription-aware PayPal webhook.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
});
const paypalBase = () => Deno.env.get("PAYPAL_MODE") === "live"
  ? "https://api-m.paypal.com"
  : "https://api-m.sandbox.paypal.com";

async function getAccessToken() {
  const id = Deno.env.get("PAYPAL_CLIENT_ID");
  const secret = Deno.env.get("PAYPAL_CLIENT_SECRET");
  if (!id || !secret) throw new Error("PayPal credentials are not configured.");
  const response = await fetch(paypalBase() + "/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(id + ":" + secret), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials"
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) throw new Error("PayPal authentication failed.");
  return body.access_token as string;
}

async function verifyPayPalEvent(req: Request, event: unknown, accessToken: string, webhookId: string) {
  const headers = req.headers;
  const verification = {
    auth_algo: headers.get("PAYPAL-AUTH-ALGO"),
    cert_url: headers.get("PAYPAL-CERT-URL"),
    transmission_id: headers.get("PAYPAL-TRANSMISSION-ID"),
    transmission_sig: headers.get("PAYPAL-TRANSMISSION-SIG"),
    transmission_time: headers.get("PAYPAL-TRANSMISSION-TIME"),
    webhook_id: webhookId,
    webhook_event: event
  };
  if (Object.values(verification).some(value => !value)) return false;
  const response = await fetch(paypalBase() + "/v1/notifications/verify-webhook-signature", {
    method: "POST",
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    body: JSON.stringify(verification)
  });
  const result = await response.json().catch(() => ({}));
  return response.ok && result.verification_status === "SUCCESS";
}

async function fetchSubscription(accessToken: string, subscriptionId: string) {
  const response = await fetch(paypalBase() + "/v1/billing/subscriptions/" + encodeURIComponent(subscriptionId), {
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Could not verify the PayPal subscription details.");
  return result;
}

serve(async req => {
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const webhookId = Deno.env.get("PAYPAL_WEBHOOK_ID");
    if (!url || !service || !webhookId) return json({ error: "Webhook configuration is incomplete." }, 503);

    const event = await req.json();
    const eventType = String(event?.event_type || "");
    const eventId = String(event?.id || "");
    if (!eventId || !eventType) return json({ error: "Malformed PayPal event." }, 400);

    const accessToken = await getAccessToken();
    if (!await verifyPayPalEvent(req, event, accessToken, webhookId)) {
      return json({ error: "Invalid PayPal webhook signature." }, 401);
    }

    const subscriptionEvent = eventType.startsWith("BILLING.SUBSCRIPTION.");
    const paymentEvent = eventType === "PAYMENT.SALE.COMPLETED" || eventType === "PAYMENT.CAPTURE.COMPLETED";
    const supported = [
      "BILLING.SUBSCRIPTION.ACTIVATED",
      "BILLING.SUBSCRIPTION.RE-ACTIVATED",
      "BILLING.SUBSCRIPTION.CANCELLED",
      "BILLING.SUBSCRIPTION.EXPIRED",
      "BILLING.SUBSCRIPTION.SUSPENDED"
    ].includes(eventType) || paymentEvent;
    if (!supported) return json({ received: true, ignored: true });

    const resource = event.resource || {};
    // For subscription lifecycle events resource.id is the subscription ID.
    // For completed sale/capture events resource.id is a payment ID, NOT a subscription ID.
    let subscriptionId = subscriptionEvent
      ? String(resource.id || "")
      : String(resource.billing_agreement_id || resource.supplementary_data?.related_ids?.subscription_id || resource.subscription_id || "");
    if (!subscriptionId) return json({ received: true, ignored: true, reason: "No related subscription ID was supplied." });

    const admin = createClient(url, service, { auth: { persistSession: false } });
    const { data: priorEvent, error: priorError } = await admin.from("uiu_paypal_webhook_events")
      .select("event_id").eq("event_id", eventId).maybeSingle();
    if (priorError) throw priorError;
    if (priorEvent) return json({ received: true, duplicate: true });

    // Resolve the household from our own pending/active subscription record first.
    // Do not trust a webhook's custom_id as the sole authority to update billing.
    const { data: membership, error: membershipError } = await admin.from("uiu_memberships")
      .select("household_id,paypal_subscription_id,pending_subscription_id")
      .or("paypal_subscription_id.eq." + subscriptionId + ",pending_subscription_id.eq." + subscriptionId)
      .maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership?.household_id) return json({ received: true, ignored: true, reason: "Subscription is not linked to a Use It Up household." });

    // Payment events may carry only a payment transaction ID. Fetch the canonical
    // subscription record to confirm its plan, status and next billing date.
    const subscription = await fetchSubscription(accessToken, subscriptionId);
    const expectedPlan = Deno.env.get("PAYPAL_PLAN_ID");
    if (expectedPlan && subscription.plan_id && subscription.plan_id !== expectedPlan) {
      return json({ received: true, ignored: true, reason: "Subscription plan does not match Use It Up Plus." });
    }
    const householdId = membership.household_id;
    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const nextBilling = subscription.billing_info?.next_billing_time || resource.billing_info?.next_billing_time || null;
    const payerId = subscription.subscriber?.payer_id || null;

    if (eventType === "BILLING.SUBSCRIPTION.ACTIVATED" || eventType === "BILLING.SUBSCRIPTION.RE-ACTIVATED" || paymentEvent) {
      if (subscription.status && subscription.status !== "ACTIVE") {
        return json({ received: true, ignored: true, reason: "PayPal subscription is not active." });
      }
      update.status = "active";
      update.paypal_subscription_id = subscriptionId;
      update.pending_subscription_id = null;
      update.cancel_at_period_end = false;
      if (nextBilling) update.paid_through = nextBilling;
      if (payerId) update.paypal_payer_id = payerId;
    } else if (eventType === "BILLING.SUBSCRIPTION.CANCELLED") {
      update.status = "cancelled";
      update.cancel_at_period_end = true;
      if (nextBilling) update.paid_through = nextBilling;
    } else if (eventType === "BILLING.SUBSCRIPTION.EXPIRED") {
      update.status = "cancelled";
      update.cancel_at_period_end = false;
      if (nextBilling) update.paid_through = nextBilling;
    } else if (eventType === "BILLING.SUBSCRIPTION.SUSPENDED") {
      update.status = "suspended";
    }

    const { error: updateError } = await admin.from("uiu_memberships")
      .update(update).eq("household_id", householdId);
    if (updateError) throw updateError;

    const { error: receiptError } = await admin.from("uiu_paypal_webhook_events")
      .insert({ event_id: eventId, event_type: eventType });
    if (receiptError && receiptError.code !== "23505") throw receiptError;
    return json({ received: true, updated: true });
  } catch (error) {
    console.error("paypal-webhook failed:", error);
    return json({ error: "Webhook processing failed." }, 500);
  }
});
