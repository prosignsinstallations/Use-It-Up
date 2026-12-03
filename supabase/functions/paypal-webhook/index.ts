// Use It Up V13.1: verified PayPal subscription events, including payment failure and reversal.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const base=()=>Deno.env.get("PAYPAL_MODE")==="live"?"https://api-m.paypal.com":"https://api-m.sandbox.paypal.com";
async function accessToken(){
 const id=Deno.env.get("PAYPAL_CLIENT_ID"),secret=Deno.env.get("PAYPAL_CLIENT_SECRET");
 if(!id||!secret)throw new Error("PayPal credentials are not configured.");
 const r=await fetch(base()+"/v1/oauth2/token",{method:"POST",headers:{Authorization:"Basic "+btoa(id+":"+secret),"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});
 const j=await r.json().catch(()=>({}));if(!r.ok||!j.access_token)throw new Error("PayPal authentication failed.");return j.access_token as string;
}
async function verify(req:Request,event:unknown,token:string,webhookId:string){
 const h=req.headers,payload={auth_algo:h.get("PAYPAL-AUTH-ALGO"),cert_url:h.get("PAYPAL-CERT-URL"),transmission_id:h.get("PAYPAL-TRANSMISSION-ID"),transmission_sig:h.get("PAYPAL-TRANSMISSION-SIG"),transmission_time:h.get("PAYPAL-TRANSMISSION-TIME"),webhook_id:webhookId,webhook_event:event};
 if(Object.values(payload).some(v=>!v))return false;
 const r=await fetch(base()+"/v1/notifications/verify-webhook-signature",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(payload)});
 const j=await r.json().catch(()=>({}));return r.ok&&j.verification_status==="SUCCESS";
}
async function getSubscription(token:string,id:string){
 const r=await fetch(base()+"/v1/billing/subscriptions/"+encodeURIComponent(id),{headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"}});
 const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error("Could not verify the PayPal subscription details.");return j;
}
serve(async req=>{
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 try{
  const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),webhookId=Deno.env.get("PAYPAL_WEBHOOK_ID"),planId=Deno.env.get("PAYPAL_PLAN_ID");
  if(!url||!service||!webhookId||!planId)return json({error:"Webhook configuration is incomplete."},503);
  const event=await req.json(),eventType=String(event?.event_type||""),eventId=String(event?.id||"");
  if(!eventId||!eventType)return json({error:"Malformed PayPal event."},400);
  const token=await accessToken();if(!await verify(req,event,token,webhookId))return json({error:"Invalid PayPal webhook signature."},401);
  const lifecycle=["BILLING.SUBSCRIPTION.ACTIVATED","BILLING.SUBSCRIPTION.RE-ACTIVATED","BILLING.SUBSCRIPTION.CANCELLED","BILLING.SUBSCRIPTION.EXPIRED","BILLING.SUBSCRIPTION.SUSPENDED"];
  const succeeded=["BILLING.SUBSCRIPTION.PAYMENT.SUCCEEDED","PAYMENT.SALE.COMPLETED","PAYMENT.CAPTURE.COMPLETED"];
  const failed=["BILLING.SUBSCRIPTION.PAYMENT.FAILED","PAYMENT.CAPTURE.DENIED"];
  const reversed=["PAYMENT.SALE.REFUNDED","PAYMENT.SALE.REVERSED"];
  const isSuccess=succeeded.includes(eventType),isFailure=failed.includes(eventType),isReversal=reversed.includes(eventType),isSubscription=eventType.startsWith("BILLING.SUBSCRIPTION.");
  if(!lifecycle.includes(eventType)&&!isSuccess&&!isFailure&&!isReversal)return json({received:true,ignored:true});
  const resource=event.resource||{};
  const subscriptionId=isSubscription?String(resource.id||resource.billing_agreement_id||resource.subscription_id||""):String(resource.billing_agreement_id||resource.supplementary_data?.related_ids?.subscription_id||resource.subscription_id||"");
  if(!subscriptionId)return json({received:true,ignored:true,reason:"No related subscription ID was supplied."});
  const admin=createClient(url,service,{auth:{persistSession:false}});
  const {data:prior,error:priorError}=await admin.from("uiu_paypal_webhook_events").select("event_id").eq("event_id",eventId).maybeSingle();
  if(priorError)throw priorError;if(prior)return json({received:true,duplicate:true});
  let membership=null;
  const active=await admin.from("uiu_memberships").select("household_id").eq("paypal_subscription_id",subscriptionId).maybeSingle();
  if(active.error)throw active.error;membership=active.data;
  if(!membership){const pending=await admin.from("uiu_memberships").select("household_id").eq("pending_subscription_id",subscriptionId).maybeSingle();if(pending.error)throw pending.error;membership=pending.data;}
  if(!membership?.household_id)return json({received:true,ignored:true,reason:"Subscription is not linked to a household."});
  const sub=await getSubscription(token,subscriptionId);
  if(sub.plan_id!==planId)return json({received:true,ignored:true,reason:"Subscription plan does not match Use It Up Plus."});
  const update:Record<string,unknown>={updated_at:new Date().toISOString()};
  const next=sub.billing_info?.next_billing_time||resource.billing_info?.next_billing_time||null,payer=sub.subscriber?.payer_id||null;
  if(eventType==="BILLING.SUBSCRIPTION.ACTIVATED"||eventType==="BILLING.SUBSCRIPTION.RE-ACTIVATED"||isSuccess){
   if(sub.status!=="ACTIVE")return json({received:true,ignored:true,reason:"PayPal subscription is not active."});
   update.status="active";update.paypal_subscription_id=subscriptionId;update.pending_subscription_id=null;update.cancel_at_period_end=false;
   if(next)update.paid_through=next;if(payer)update.paypal_payer_id=payer;
  }else if(isFailure){
   update.status="past_due";update.paypal_subscription_id=subscriptionId;update.pending_subscription_id=null;
  }else if(isReversal){
   update.status="past_due";update.paypal_subscription_id=subscriptionId;update.pending_subscription_id=null;update.paid_through=new Date().toISOString();
  }else if(eventType==="BILLING.SUBSCRIPTION.CANCELLED"){
   update.status="cancelled";update.cancel_at_period_end=true;if(next)update.paid_through=next;
  }else if(eventType==="BILLING.SUBSCRIPTION.EXPIRED"){
   update.status="cancelled";update.cancel_at_period_end=false;update.paid_through=new Date().toISOString();
  }else if(eventType==="BILLING.SUBSCRIPTION.SUSPENDED"){
   update.status="suspended";
  }
  const {error:updateError}=await admin.from("uiu_memberships").update(update).eq("household_id",membership.household_id);
  if(updateError)throw updateError;
  const {error:receiptError}=await admin.from("uiu_paypal_webhook_events").insert({event_id:eventId,event_type:eventType});
  if(receiptError&&receiptError.code!=="23505")throw receiptError;
  return json({received:true,updated:true});
 }catch(error){console.error("paypal-webhook failed:",error);return json({error:"Webhook processing failed."},500)}
});
