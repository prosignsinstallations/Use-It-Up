// Use It Up V13.1: idempotent household-owner PayPal cancellation.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const base=()=>Deno.env.get("PAYPAL_MODE")==="live"?"https://api-m.paypal.com":"https://api-m.sandbox.paypal.com";
async function getToken(id:string,secret:string){
 const r=await fetch(base()+"/v1/oauth2/token",{method:"POST",headers:{Authorization:"Basic "+btoa(id+":"+secret),"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});
 const j=await r.json().catch(()=>({}));if(!r.ok||!j.access_token)throw new Error("PayPal authentication failed.");return j.access_token as string;
}
serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 try{
  const auth=req.headers.get("Authorization")||"",url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),id=Deno.env.get("PAYPAL_CLIENT_ID"),secret=Deno.env.get("PAYPAL_CLIENT_SECRET");
  if(!auth.startsWith("Bearer ")||!url||!anon||!service||!id||!secret)return reply({error:"Billing configuration is incomplete."},503);
  const user=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
  const {data:u,error:ue}=await user.auth.getUser();if(ue||!u.user)return reply({error:"Please sign in again."},401);
  const {data:m,error:me}=await user.from("household_members").select("household_id,role").eq("user_id",u.user.id).maybeSingle();
  if(me||!m||m.role!=="owner")return reply({error:"Only the household owner can cancel renewal."},403);
  const admin=createClient(url,service,{auth:{persistSession:false}});
  const {data:record,error:re}=await admin.from("uiu_memberships").select("paypal_subscription_id,paid_through,status").eq("household_id",m.household_id).maybeSingle();
  if(re)throw re;if(!record?.paypal_subscription_id)return reply({error:"There is no PayPal subscription to cancel."},400);
  const token=await getToken(id,secret),idEncoded=encodeURIComponent(record.paypal_subscription_id);
  const currentResponse=await fetch(base()+"/v1/billing/subscriptions/"+idEncoded,{headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"}});
  const current=await currentResponse.json().catch(()=>({}));if(!currentResponse.ok)throw new Error("Could not confirm the PayPal subscription status.");
  const paypalStatus=String(current.status||"").toUpperCase();
  if(["ACTIVE","SUSPENDED","APPROVAL_PENDING"].includes(paypalStatus)){
   const cancelResponse=await fetch(base()+"/v1/billing/subscriptions/"+idEncoded+"/cancel",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({reason:"Household owner requested cancellation of future renewals."})});
   if(!cancelResponse.ok&&cancelResponse.status!==204){const detail=await cancelResponse.json().catch(()=>({}));throw new Error(detail.message||"PayPal could not cancel the subscription.");}
  }else if(!["CANCELLED","EXPIRED"].includes(paypalStatus))return reply({error:"PayPal returned an unexpected subscription status. No local billing change was made."},409);
  const {data:updated,error:updateError}=await admin.from("uiu_memberships").update({status:"cancelled",cancel_at_period_end:paypalStatus!=="EXPIRED",updated_at:new Date().toISOString()}).eq("household_id",m.household_id).select("household_id").maybeSingle();
  if(updateError)throw updateError;if(!updated?.household_id)throw new Error("PayPal cancellation was confirmed, but the household billing record could not be updated. Please refresh or contact support.");
  return reply({message:record.paid_through&&new Date(record.paid_through)>new Date()?"Renewal cancelled. Plus access is retained until "+new Date(record.paid_through).toLocaleDateString("en-AU")+".":"Subscription cancellation confirmed."});
 }catch(error){console.error("cancel-plus-subscription failed:",error);return reply({error:error instanceof Error?error.message:"Could not cancel renewal."},500)}
});
