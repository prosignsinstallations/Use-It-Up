// Use It Up V12: secure AI recipe creator. Requires GEMINI_API_KEY and Supabase JWT verification.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const safetyTerms = ["onion", "garlic", "chocolate", "grape", "raisin", "xylitol", "alcohol", "macadamia", "cooked bone"];
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  try {
    const auth = req.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return reply({ error: "Please sign in first." }, 401);
    const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), key = Deno.env.get("GEMINI_API_KEY");
    if (!url || !anon) return reply({ error: "Supabase function configuration is incomplete." }, 500);
    if (!key) return reply({ error: "The secure Gemini API key is not configured in Supabase secrets." }, 503);
    const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return reply({ error: "Your session has expired. Please sign in again." }, 401);
    const { data: plus, error: plusError } = await userClient.rpc("has_useitup_plus");
    if (plusError) return reply({ error: "The membership database is not ready. Install the Version 12 migration." }, 503);
    if (!plus) return reply({ error: "AI recipe creation is a Use It Up Plus feature. Your household can subscribe for $5.99 AUD per month after its 14-day trial. No automatic charge is made." }, 403);

    const body = await req.json();
    const ingredients = Array.isArray(body.ingredients) ? body.ingredients.map((v: unknown) => String(v).trim()).filter(Boolean).slice(0, 40) : [];
    if (!ingredients.length) return reply({ error: "Enter at least one ingredient." }, 400);
    const category = String(body.category || "all").slice(0, 60);
    const servings = Math.max(1, Math.min(12, Number(body.servings) || 2));
    const model = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";
    const pantry = Array.isArray(body.pantryItems) ? body.pantryItems.slice(0, 60).map((x: any) => ({ name: String(x.name || "").slice(0, 80), quantity: String(x.quantity || "").slice(0, 50), location: String(x.location || "").slice(0, 30), useBy: String(x.useBy || "").slice(0, 20) })) : [];
    const mode = String(body.mode || "recipes").slice(0, 30);
    const prompt = `You are Use It Up's careful Australian household recipe creator. Return UP TO THREE genuinely distinct, practical recipes. Three is the target when three suitable recipes are possible; never pad with implausible or repetitive ideas. Return fewer if the ingredients do not support three sensible recipes, and explain why. If none is sensible, return an empty recipes array.

User-entered ingredients (the user says these are on hand): ${JSON.stringify(ingredients)}
Pantry context (only these are also on hand): ${JSON.stringify(pantry)}
Mode: ${mode}. Dietary/category filter: ${category}. Servings: ${servings}.

Rules:
- Use metric quantities and Australian English (capsicum, coriander, spring onions, plain flour, thickened cream, beef mince).
- Provide exact ingredient names, amounts and units in matching arrays; sensible preparation/cooking time; difficulty; servings; and 3–8 numbered clear steps.
- Separate on-hand ingredients from missing ingredients. Do not silently claim a missing item is available. Use missingIngredients for extras.
- Respect category filters strictly: vegan, vegetarian, dairy-free and gluten-free. Baby, Dog and Cat must return only the selected category.
- Baby food: no honey for under-12-months, no choking hazards, age-appropriate texture and allergen introduction cautions. Do not make medical claims.
- Dog/cat recipes are occasional treats only, never complete diets. NEVER use onion, garlic, chocolate, grapes, raisins, xylitol, alcohol, macadamias, cooked bones, high salt or unsafe seasonings. If a safe treat cannot be made, return no pet recipe.
- Do not claim food is safe beyond its use-by date or provide food-safety guarantees.
- Keep recipes realistic, affordable and suitable for an Australian home kitchen.
Return JSON only: {"recipes":[{"name":"...","desc":"...","time":"25 min","difficulty":"Easy","serves":${servings},"types":["..."],"emoji":"🍲","ingredients":["..."],"amounts":[1],"units":["cup"],"steps":["..."],"onHandIngredients":["..."],"missingIngredients":["..."],"safety":""}],"message":""}`;
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.68, maxOutputTokens: 5500 } }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return reply({ error: payload?.error?.message || `Gemini returned HTTP ${response.status}.`, retryable: response.status === 429 || response.status >= 500 }, response.status === 429 ? 429 : 502);
    const raw = payload?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "";
    let parsed: any; try { parsed = JSON.parse(raw.replace(/^```json\s*/i, "").replace(/```$/, "").trim()); } catch { return reply({ error: "The AI response could not be read. Please try again." }, 502); }
    const recipes = Array.isArray(parsed.recipes) ? parsed.recipes.slice(0, 3).filter((r: any) => r && typeof r.name === "string" && Array.isArray(r.ingredients) && r.ingredients.length >= 2 && Array.isArray(r.steps) && r.steps.length >= 3 && Array.isArray(r.amounts) && Array.isArray(r.units) && r.amounts.length === r.ingredients.length && r.units.length === r.ingredients.length) : [];
    if (["Dog", "Cat"].includes(category)) {
      const unsafe = recipes.filter((r: any) => JSON.stringify(r).toLowerCase().includes("xylitol") || safetyTerms.some(term => JSON.stringify(r.ingredients).toLowerCase().includes(term)));
      for (const r of unsafe) recipes.splice(recipes.indexOf(r), 1);
    }
    return reply({ recipes, message: String(parsed.message || (recipes.length < 3 ? `Only ${recipes.length} suitable recipe${recipes.length === 1 ? " was" : "s were"} found. Add another ingredient for more variety.` : "")), targetMaximum: 3, returned: recipes.length });
  } catch (error) { console.error("create-recipes-from-ingredients failed:", error); return reply({ error: "Recipe creation had a server error. Please try again shortly." }, 500); }
});
