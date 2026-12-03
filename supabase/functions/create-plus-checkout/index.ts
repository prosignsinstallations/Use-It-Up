// Use It Up V12: household-level PayPal subscription. User must click to subscribe.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const paypalBase=()=>Deno.env.get("PAYPAL_MODE")==="live"?"https://api-m.paypal.com":"https://api-m.sandbox.paypal.com";
async function accessToken(){const id=Deno.env.get("PAYPAL_CLIENT_ID"),secret=Deno.env.get("PAYPAL_CLIENT_SECRET");if(!id||!secret)throw new Error("PayPal credentials are not configured.");const r=await fetch(`${paypalBase()}/v1/oauth2/token`,{method:"POST",headers:{Authorization:`Basic ${btoa(`${id}:${secret}`)}`,"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});const j=await r.json();if(!r.ok)throw new Error(j.error_description||"Could not connect to PayPal.");return j.access_token;}
serve(async req=>{if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return reply({error:"Method not allowed."},405);try{
 const auth=req.headers.get("Authorization")||"";if(!auth.startsWith("Bearer "))return reply({error:"Please sign in first."},401);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),origin=Deno.env.get("APP_ORIGIN"),plan=Deno.env.get("PAYPAL_PLAN_ID");if(!url||!anon||!service||!origin||!plan)return reply({error:"PayPal and Supabase secrets are incomplete."},503);
 const user=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});const {data:u,error:ue}=await user.auth.getUser();if(ue||!u.user)return reply({error:"Your session has expired."},401);
 const {data:m,error:me}=await user.from("household_members").select("household_id,role").eq("user_id",u.user.id).maybeSingle();if(me||!m)return reply({error:"Your household is not connected."},403);if(m.role!=="owner")return reply({error:"Only the household owner can subscribe."},403);
 const {data:memberRows,error:memberError}=await user.from("household_members").select("user_id").eq("household_id",m.household_id);if(memberError)throw memberError;if((memberRows||[]).length>6)return reply({error:"This household exceeds the six-member limit. Remove a member before subscribing."},400);
 const admin=createClient(url,service,{auth:{persistSession:false}});const {data:membership}=await admin.from("uiu_memberships").select("status,paid_through,paypal_subscription_id").eq("household_id",m.household_id).maybeSingle();
 if(membership?.status==="active"&&membership.paid_through&&new Date(membership.paid_through).getTime()>Date.now())return reply({error:"This household already has an active Plus subscription."},409);
 const token=await accessToken();const response=await fetch(`${paypalBase()}/v1/billing/subscriptions`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json","PayPal-Request-Id":crypto.randomUUID()},body:JSON.stringify({plan_id:plan,custom_id:m.household_id,subscriber:{email_address:u.user.email},application_context:{brand_name:"Use It Up",locale:"en-AU",shipping_preference:"NO_SHIPPING",user_action:"SUBSCRIBE_NOW",return_url:`${origin.replace(/\/$/,"")}/?billing=success`,cancel_url:`${origin.replace(/\/$/,"")}/?billing=cancelled`}})});
 const payload=await response.json();if(!response.ok)throw new Error(payload?.message||payload?.details?.[0]?.description||"PayPal could not create the subscription.");
 const approval=payload.links?.find((x:any)=>x.rel==="approve")?.href;if(!approval)throw new Error("PayPal did not return an approval link.");
 if(typeof payload.id!=="string"||!payload.id.trim())throw new Error("PayPal did not return a valid subscription reference.");
 // Persist the PayPal subscription reference before returning the approval link.
 // The signed webhook uses this pending reference to map activation/payment events
 // to the correct household. Never send the user to PayPal if this link failed.
 const {error:linkError}=await admin.from("uiu_memberships")
   .update({paypal_subscription_id:payload.id,pending_subscription_id:payload.id,updated_at:new Date().toISOString()})
   .eq("household_id",m.household_id);
 if(linkError){
   try{await fetch(`${paypalBase()}/v1/billing/subscriptions/${encodeURIComponent(payload.id)}/cancel`,{
     method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},
     body:JSON.stringify({reason:"Use It Up could not securely link this subscription to the household."})
   });}catch{/* best-effort cleanup */}
   throw new Error("The subscription could not be linked to your household. No approval link was issued. Please try again or contact support.");
 }
 return reply({url:approval,subscriptionId:payload.id,message:"Continue to PayPal to actively approve the household subscription."});
}catch(error){console.error("create-plus-checkout failed:",error);return reply({error:error instanceof Error?error.message:"Could not start PayPal checkout."},500)}});
