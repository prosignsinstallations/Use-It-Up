// Use It Up V13.1: owner-authorised household invitations.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const hex = (bytes: Uint8Array) => Array.from(bytes).map(x => x.toString(16).padStart(2, "0")).join("");
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  let inviteId: string | null = null;
  try {
    const auth = req.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return reply({ error: "Please sign in first." }, 401);
    const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), origin = Deno.env.get("APP_ORIGIN");
    if (!url || !anon || !service || !origin) return reply({ error: "Invitation secrets are incomplete. Configure SUPABASE_SERVICE_ROLE_KEY and APP_ORIGIN." }, 503);
    const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return reply({ error: "Your session has expired." }, 401);
    const body = await req.json(), email = String(body.email || "").trim().toLowerCase(), role = body.role === "child" ? "child" : "adult";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Enter a valid email address." }, 400);
    if (email === String(userData.user.email || "").toLowerCase()) return reply({ error: "You are already the owner of this household." }, 400);
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const tokenHash = hex(new Uint8Array(digest));
    const { data: invite, error: inviteError } = await userClient.rpc("create_useitup_invite", { p_email: email, p_role: role, p_token_hash: tokenHash });
    if (inviteError) return reply({ error: inviteError.message }, 400);
    const row = Array.isArray(invite) ? invite[0] : invite; inviteId = row?.invite_id;
    if (!inviteId) return reply({ error: "The invitation could not be created." }, 500);
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const redirectTo = `${origin.replace(/\/$/, "")}/?invite=${encodeURIComponent(token)}`;
    const { error: sendError } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo, data: { useitup_household_invite: true } });
    if (!sendError) return reply({ message: `Invitation email sent to ${email}. They must accept it using this email address.` });
    // Existing accounts cannot be invited with the Auth invite endpoint. Use a magic link delivered through Resend.
    if (/already|registered|exists/i.test(sendError.message || "")) {
      const resendKey = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("RESEND_FROM_EMAIL");
      if (!resendKey || !from) throw new Error("This email already has a Use It Up account. Configure RESEND_API_KEY and RESEND_FROM_EMAIL to email existing members, or use a new email address.");
      const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo } });
      if (linkError || !linkData?.properties?.action_link) throw new Error(linkError?.message || "Could not create a secure sign-in link.");
      const emailResponse = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [email], subject: "Join a Use It Up household", html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#24392d"><h1>You're invited to a shared kitchen</h1><p>A household owner has invited you to join their Use It Up household as a ${role === "child" ? "child member" : "adult member"}.</p><p><a href="${linkData.properties.action_link}" style="display:inline-block;background:#315f49;color:#fff;padding:13px 20px;border-radius:10px;text-decoration:none;font-weight:bold">Accept invitation</a></p><p>This invitation expires in seven days. If you were not expecting it, you can ignore this email.</p></div>` }) });
      if (!emailResponse.ok) throw new Error(`Invitation email could not be sent (Resend HTTP ${emailResponse.status}).`);
      return reply({ message: `Secure invitation email sent to ${email}.` });
    }
    throw new Error(sendError.message || "The invitation email could not be sent.");
  } catch (error) {
    try { if (inviteId) { const url = Deno.env.get("SUPABASE_URL"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"); if (url && service) await createClient(url, service).from("uiu_household_invites").delete().eq("id", inviteId); } } catch { /* best-effort cleanup */ }
    console.error("invite-household-member failed:", error); return reply({ error: error instanceof Error ? error.message : "Invitation failed." }, 500);
  }
});
