// Use It Up V12: PayPal webhook. Set Verify JWT OFF for this function only.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const base=()=>Deno.env.get("PAYPAL_MODE")==="live"?"https://api-m.paypal.com":"https://api-m.sandbox.paypal.com";
async function token(){const id=Deno.env.get("PAYPAL_CLIENT_ID"),secret=Deno.env.get("PAYPAL_CLIENT_SECRET");if(!id||!secret)throw new Error("PayPal credentials are missing.");const r=await fetch(`${base()}/v1/oauth2/token`,{method:"POST",headers:{Authorization:`Basic ${btoa(`${id}:${secret}`)}`,"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});const j=await r.json();if(!r.ok)throw new Error("PayPal authentication failed.");return j.access_token;}
serve(async req=>{if(req.method!=="POST")return new Response("Method not allowed",{status:405});try{
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),webhookId=Deno.env.get("PAYPAL_WEBHOOK_ID");if(!url||!service||!webhookId)throw new Error("Webhook configuration is incomplete.");
 const event=await req.json();const access=await token();const h=req.headers;const verification={auth_algo:h.get("PAYPAL-AUTH-ALGO"),cert_url:h.get("PAYPAL-CERT-URL"),transmission_id:h.get("PAYPAL-TRANSMISSION-ID"),transmission_sig:h.get("PAYPAL-TRANSMISSION-SIG"),transmission_time:h.get("PAYPAL-TRANSMISSION-TIME"),webhook_id:webhookId,webhook_event:event};
 const vr=await fetch(`${base()}/v1/notifications/verify-webhook-signature`,{method:"POST",headers:{Authorization:`Bearer ${access}`,"Content-Type":"application/json"},body:JSON.stringify(verification)});const verified=await vr.json();if(!vr.ok||verified.verification_status!=="SUCCESS")return new Response("Invalid webhook signature",{status:401});
 const admin=createClient(url,service,{auth:{persistSession:false}});if(event.id){const {data:seen,error:seenError}=await admin.from("uiu_paypal_webhook_events").select("event_id").eq("event_id",event.id).maybeSingle();if(seenError)throw seenError;if(seen)return new Response(JSON.stringify({received:true,duplicate:true}),{headers:{"Content-Type":"application/json"}});}const resource=event.resource||{};const subId=resource.id||resource.billing_agreement_id||resource.supplementary_data?.related_ids?.subscription_id;let householdId=resource.custom_id||resource.custom||null;
 if(!householdId&&subId){const {data}=await admin.from("uiu_memberships").select("household_id").eq("paypal_subscription_id",subId).maybeSingle();householdId=data?.household_id||null;}
 if(!householdId)return new Response(JSON.stringify({received:true,ignored:true}),{headers:{"Content-Type":"application/json"}});
 const nextBilling=resource.billing_info?.next_billing_time||resource.billing_agreement_details?.next_billing_date||null;
 const update:any={updated_at:new Date().toISOString()};
 if(["BILLING.SUBSCRIPTION.ACTIVATED","BILLING.SUBSCRIPTION.RE-ACTIVATED"].includes(event.event_type)){update.status="active";update.paypal_subscription_id=subId;update.pending_subscription_id=null;update.cancel_at_period_end=false;if(nextBilling)update.paid_through=nextBilling;}
 else if(event.event_type==="PAYMENT.SALE.COMPLETED"||event.event_type==="PAYMENT.CAPTURE.COMPLETED"){update.status="active";if(subId)update.paypal_subscription_id=subId;if(nextBilling)update.paid_through=nextBilling;else update.paid_through=new Date(Date.now()+31*86400000).toISOString();}
 else if(["BILLING.SUBSCRIPTION.CANCELLED","BILLING.SUBSCRIPTION.EXPIRED"].includes(event.event_type)){update.status="cancelled";update.cancel_at_period_end=true;}
 else if(event.event_type==="BILLING.SUBSCRIPTION.SUSPENDED"){update.status="suspended";}
 else return new Response(JSON.stringify({received:true,ignored:true}),{headers:{"Content-Type":"application/json"}});
 const {error}=await admin.from("uiu_memberships").update(update).eq("household_id",householdId);if(error)throw error;
 if(event.id){const {error:receiptError}=await admin.from("uiu_paypal_webhook_events").insert({event_id:event.id,event_type:String(event.event_type||"unknown")});if(receiptError&&receiptError.code!=="23505")throw receiptError;}
 return new Response(JSON.stringify({received:true}),{headers:{"Content-Type":"application/json"}});
}catch(error){console.error("paypal-webhook failed:",error);return new Response("Webhook processing failed",{status:500})}});
