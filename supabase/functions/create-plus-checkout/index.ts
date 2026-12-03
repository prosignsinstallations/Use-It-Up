// Use It Up V13.1: atomic checkout lock, stale approval reconciliation and household-safe PayPal subscriptions.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const base=()=>Deno.env.get("PAYPAL_MODE")==="live"?"https://api-m.paypal.com":"https://api-m.sandbox.paypal.com";
async function accessToken(){
 const id=Deno.env.get("PAYPAL_CLIENT_ID"),secret=Deno.env.get("PAYPAL_CLIENT_SECRET");
 if(!id||!secret)throw new Error("PayPal credentials are not configured.");
 const r=await fetch(base()+"/v1/oauth2/token",{method:"POST",headers:{Authorization:"Basic "+btoa(id+":"+secret),"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});
 const j=await r.json().catch(()=>({}));if(!r.ok||!j.access_token)throw new Error("Could not authenticate with PayPal.");return j.access_token as string;
}
async function cancelSubscription(token:string,id:string){
 const r=await fetch(base()+"/v1/billing/subscriptions/"+encodeURIComponent(id)+"/cancel",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({reason:"Use It Up checkout was abandoned or could not be linked safely."})});
 return r.ok||r.status===204;
}
serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 let admin:any=null,householdId:string|null=null,lockId:string|null=null,token:string|null=null,createdId:string|null=null,linked=false;
 try{
  const auth=req.headers.get("Authorization")||"";
  if(!auth.startsWith("Bearer "))return reply({error:"Please sign in first."},401);
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),origin=Deno.env.get("APP_ORIGIN"),plan=Deno.env.get("PAYPAL_PLAN_ID");
  if(!url||!anon||!service||!origin||!plan)return reply({error:"PayPal and Supabase secrets are incomplete."},503);
  const originUrl=new URL(origin);if(originUrl.protocol!=="https:"&&originUrl.hostname!=="localhost")return reply({error:"APP_ORIGIN must use HTTPS."},503);
  const user=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
  const {data:u,error:ue}=await user.auth.getUser();if(ue||!u.user)return reply({error:"Your session has expired."},401);
  const {data:m,error:me}=await user.from("household_members").select("household_id,role").eq("user_id",u.user.id).maybeSingle();
  if(me||!m)return reply({error:"Your household is not connected."},403);if(m.role!=="owner")return reply({error:"Only the household owner can subscribe."},403);
  householdId=m.household_id;
  const {data:members,error:memberError}=await user.from("household_members").select("user_id").eq("household_id",householdId);
  if(memberError)throw memberError;if((members||[]).length>6)return reply({error:"This household exceeds the six-member limit. Remove a member before subscribing."},400);
  admin=createClient(url,service,{auth:{persistSession:false}});
  const {data:membership,error:membershipError}=await admin.from("uiu_memberships").select("status,paid_through,paypal_subscription_id,pending_subscription_id,updated_at").eq("household_id",householdId).maybeSingle();
  if(membershipError)throw membershipError;if(!membership)return reply({error:"The household billing record is not ready. Please refresh or contact support."},409);
  const paidThrough=membership.paid_through?new Date(membership.paid_through).getTime():0;
  if(membership.status==="active")return reply({error:"This household already has a PayPal subscription linked. Refresh the membership panel or contact support if it does not appear active."},409);
  if((membership.status==="cancelled"||membership.status==="canceled")&&paidThrough>Date.now())return reply({error:"Your current Plus access is already paid through "+new Date(paidThrough).toLocaleDateString("en-AU")+". You can subscribe again after that date."},409);
  if(membership.status==="past_due"||membership.status==="suspended")return reply({error:"Your existing PayPal subscription needs attention. Check its status in PayPal before starting another subscription."},409);
  if(membership.pending_subscription_id){
   const pendingId=String(membership.pending_subscription_id),updatedAt=new Date(membership.updated_at||0).getTime(),age=Date.now()-updatedAt;
   if(pendingId.startsWith("creating:")){
    if(age<5*60*1000)return reply({error:"A checkout is already being started for this household. Please wait a moment and refresh."},409);
    const {data:cleared,error:clearError}=await admin.from("uiu_memberships").update({pending_subscription_id:null,updated_at:new Date().toISOString()}).eq("household_id",householdId).eq("pending_subscription_id",pendingId).select("household_id").maybeSingle();
    if(clearError)throw clearError;if(!cleared)return reply({error:"Another checkout is still being started. Please refresh and try again shortly."},409);
   }else{
    if(age<30*60*1000)return reply({error:"A PayPal approval is already in progress for this household. Finish it or wait 30 minutes before starting another checkout."},409);
    token=await accessToken();
    const pendingResponse=await fetch(base()+"/v1/billing/subscriptions/"+encodeURIComponent(pendingId),{headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"}});
    const pending=pendingResponse.status===404?null:await pendingResponse.json().catch(()=>({}));
    if(pendingResponse.status!==404&&!pendingResponse.ok)throw new Error("Could not reconcile the previous PayPal approval.");
    if(pending?.plan_id&&pending.plan_id!==plan)return reply({error:"The existing PayPal approval does not match the Use It Up Plus plan. Please contact support."},409);
    const pendingStatus=String(pending?.status||"").toUpperCase();
    if(pendingStatus==="ACTIVE"){
     const {error:syncError}=await admin.from("uiu_memberships").update({status:"active",paypal_subscription_id:pendingId,pending_subscription_id:null,cancel_at_period_end:false,paid_through:pending.billing_info?.next_billing_time||membership.paid_through,updated_at:new Date().toISOString()}).eq("household_id",householdId).eq("pending_subscription_id",pendingId);
     if(syncError)throw syncError;
     return reply({error:"Your PayPal subscription is already active. Refresh the membership panel."},409);
    }
    if(pendingStatus==="APPROVAL_PENDING"||pendingStatus==="SUSPENDED"){
     if(!await cancelSubscription(token,pendingId))throw new Error("The previous PayPal approval could not be cancelled safely. Please contact support before retrying.");
    }else if(pendingStatus!=="CANCELLED"&&pendingStatus!=="EXPIRED"&&pendingResponse.status!==404){
     return reply({error:"The previous PayPal subscription is in an unexpected state. Please contact support before retrying."},409);
    }
    const {data:cleared,error:clearError}=await admin.from("uiu_memberships").update({paypal_subscription_id:null,pending_subscription_id:null,updated_at:new Date().toISOString()}).eq("household_id",householdId).eq("pending_subscription_id",pendingId).select("household_id").maybeSingle();
    if(clearError)throw clearError;if(!cleared)return reply({error:"The previous PayPal approval changed while being checked. Refresh and try again."},409);
   }
  }
  lockId="creating:"+crypto.randomUUID();
  const {data:locked,error:lockError}=await admin.from("uiu_memberships").update({pending_subscription_id:lockId,updated_at:new Date().toISOString()}).eq("household_id",householdId).is("pending_subscription_id",null).select("household_id").maybeSingle();
  if(lockError)throw lockError;if(!locked?.household_id)return reply({error:"Another checkout is already being started for this household. Please wait and refresh."},409);
  token=token||await accessToken();
  const response=await fetch(base()+"/v1/billing/subscriptions",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json","PayPal-Request-Id":crypto.randomUUID()},body:JSON.stringify({plan_id:plan,custom_id:householdId,subscriber:{email_address:u.user.email},application_context:{brand_name:"Use It Up",locale:"en-AU",shipping_preference:"NO_SHIPPING",user_action:"SUBSCRIBE_NOW",return_url:originUrl.origin+"/?billing=success",cancel_url:originUrl.origin+"/?billing=cancelled"}})});
  const payload=await response.json().catch(()=>({}));if(!response.ok)throw new Error(payload?.message||payload?.details?.[0]?.description||"PayPal could not create the subscription.");
  createdId=typeof payload.id==="string"?payload.id.trim():"";if(!createdId)throw new Error("PayPal did not return a valid subscription reference.");
  const approval=payload.links?.find((x:any)=>x.rel==="approve")?.href;if(!approval)throw new Error("PayPal did not return an approval link.");
  const {data:linkedRow,error:linkError}=await admin.from("uiu_memberships").update({paypal_subscription_id:createdId,pending_subscription_id:createdId,updated_at:new Date().toISOString()}).eq("household_id",householdId).eq("pending_subscription_id",lockId).select("household_id").maybeSingle();
  if(linkError)throw linkError;if(!linkedRow?.household_id)throw new Error("The PayPal subscription could not be securely linked to your household.");
  linked=true;return reply({url:approval,subscriptionId:createdId,message:"Continue to PayPal to actively approve the household subscription."});
 }catch(error){
  if(createdId&&token&&!linked){try{await cancelSubscription(token,createdId)}catch{}}
  if(admin&&householdId&&lockId&&!linked){try{await admin.from("uiu_memberships").update({pending_subscription_id:null,updated_at:new Date().toISOString()}).eq("household_id",householdId).eq("pending_subscription_id",lockId)}catch{}}
  console.error("create-plus-checkout failed:",error);return reply({error:error instanceof Error?error.message:"Could not start PayPal checkout."},500);
 }
});
