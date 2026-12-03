// Use It Up V13.1: private, authenticated Gemini photo recognition.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  try {
    const auth = req.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return reply({ error: "Please sign in first." }, 401);
    const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), key = Deno.env.get("GEMINI_API_KEY");
    if (!url || !anon) return reply({ error: "Supabase function configuration is incomplete." }, 500);
    if (!key) return reply({ error: "The secure Gemini API key is not configured in Supabase secrets." }, 503);
    const supabase = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) return reply({ error: "Your session has expired. Please sign in again." }, 401);
    const body = await req.json();
    const image = String(body.image || ""), mimeType = String(body.mimeType || "image/jpeg");
    if (!image || image.length > 11_000_000) return reply({ error: "Choose one clear kitchen photo under 8 MB." }, 400);
    if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) return reply({ error: "Please use a JPG, PNG or WebP photo." }, 415);
    const { data: quota, error: quotaError } = await supabase.rpc("consume_useitup_ai_scan");
    if (quotaError) return reply({ error: "The scan allowance could not be checked. Install the Version 13.1 database migration." }, 503);
    const usage = Array.isArray(quota) ? quota[0] : quota;
    if (!usage?.allowed) return reply({ error: "Your three free AI kitchen scans for this calendar month have been used. Use It Up Plus includes expanded scanning. Your household can subscribe for $5.99 AUD per month after its 14-day trial." , remaining: 0 }, 429);
    const model = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
    const prompt = `Identify visible food and grocery ingredients in this kitchen photo. The storage area is ${String(body.location || "Kitchen").slice(0, 20)}. Return only items that are clearly visible. Do not guess hidden contents, brand, use-by date, food safety or exact weights. Provide an approximate quantity only when visually reasonable; otherwise say "check quantity". Do not infer that food is safe to eat. Use Australian ingredient names (capsicum, coriander, spring onions). Return JSON only: {"items":[{"name":"...","quantity":"...","suggested_days":null,"confidence":"high|medium|low","notes":""}],"message":""}. Maximum 30 items. Keep uncertain items with low confidence or omit them.`;
    let response: Response | null = null;
    let payload: any = {};
    for (let attempt = 0; attempt < 3; attempt++) {
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: image } }] }], generationConfig: { responseMimeType: "application/json", maxOutputTokens: 3000 } }),
      });
      payload = await response.json().catch(() => ({}));
      if (response.ok || ![429, 500, 502, 503, 504].includes(response.status) || attempt === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
    if (!response?.ok) return reply({ error: payload?.error?.message || `Gemini returned HTTP ${response?.status || 502}. The photo remains saved in your kitchen scan library.`, retryable: response?.status === 429 || (response?.status || 0) >= 500 }, response?.status === 429 ? 429 : 502);
    const raw = payload?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "";
    let parsed: any; try { parsed = JSON.parse(raw.replace(/^```json\s*/i, "").replace(/```$/, "").trim()); } catch { return reply({ error: "The photo result could not be read. Your photo remains saved; please try again." }, 502); }
    const items = Array.isArray(parsed.items) ? parsed.items.filter((x: any) => x && typeof x.name === "string" && x.name.trim()).slice(0, 30).map((x: any) => ({ name: x.name.trim().slice(0, 80), quantity: String(x.quantity || "Check quantity").slice(0, 50), suggested_days: null, confidence: ["high", "medium", "low"].includes(x.confidence) ? x.confidence : "medium", notes: String(x.notes || "").slice(0, 120) })) : [];
    return reply({ items, message: String(parsed.message || "Review every item before saving."), remainingFreeScans: usage.remaining ?? null, plus: !!usage.plus });
  } catch (error) { console.error("recognise-kitchen-photo failed:", error); return reply({ error: "Photo recognition could not complete. Your photo may still be saved in the scan library." }, 500); }
});
