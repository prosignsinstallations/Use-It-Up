// Use It Up V13.1: secure AI recipe creator. Requires GEMINI_API_KEY and Supabase JWT verification.
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.0";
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
    if (plusError) return reply({ error: "The membership database is not ready. Install the Version 13.1 migration." }, 503);
    if (!plus) return reply({ error: "AI recipe creation is a Use It Up Plus feature. Your household can subscribe for $5.99 AUD per month after its 14-day trial. No automatic charge is made." }, 403);

    const body = await req.json();
    const ingredients = Array.isArray(body.ingredients) ? body.ingredients.map((v: unknown) => String(v).trim()).filter(Boolean).slice(0, 40) : [];
    if (!ingredients.length) return reply({ error: "Enter at least one ingredient." }, 400);
    const category = String(body.category || "all").slice(0, 60);
    const servings = Math.max(1, Math.min(12, Number(body.servings) || 2));
    const model = Deno.env.get("GEMINI_MODEL") || "gemini-3.5-flash-lite";
    const mode = String(body.mode || "recipes").slice(0, 30);
    const minRecipes = mode === "dinner" ? 1 : 6;
    const maxRecipes = mode === "dinner" ? 3 : 8;
    const includePantryStaples = body.includePantryStaples === true;
    const pantry = Array.isArray(body.pantryItems) ? body.pantryItems.slice(0, 60).map((x: any) => ({ name: String(x.name || "").slice(0, 80), quantity: String(x.quantity || "").slice(0, 50), location: String(x.location || "").slice(0, 30), useBy: String(x.useBy || "").slice(0, 20), status: String(x.status || "").slice(0, 20) })) : [];
    const quantityRule = mode === "dinner"
      ? "Return up to THREE distinct, practical dinner ideas. Aim for three when possible; never pad with unsuitable or repetitive ideas."
      : "Return SIX TO EIGHT genuinely distinct, practical recipes when the ingredients support that many. Aim for at least six and up to eight; vary meal type, cooking method and flavour. Never pad with implausible, repetitive or unsafe ideas. Return fewer only when the available ingredients genuinely cannot support six sensible recipes, and explain why.";
    const pantryStaples = includePantryStaples ? ["cooking oil", "salt", "black pepper"] : [];
    const prompt = `You are Use It Up's careful Australian household recipe creator. ${quantityRule} If no sensible recipe is possible, return an empty recipes array.

User-entered ingredients (the user says these are on hand): ${JSON.stringify(ingredients)}
Pantry context (only these are also on hand): ${JSON.stringify(pantry)}
Basic staples assumed available only because the user enabled that option: ${JSON.stringify(pantryStaples)}
Mode: ${mode}. Dietary/category filter: ${category}. Servings: ${servings}.
Prioritise pantry items marked status "soon" and items with the earliest use-by dates. Clearly separate ingredients on hand from ingredients that need to be bought.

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
    let response: Response | null = null;
    let payload: any = {};
    for (let attempt = 0; attempt < 3; attempt++) {
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", maxOutputTokens: 9000 } }),
      });
      payload = await response.json().catch(() => ({}));
      if (response.ok || ![429, 500, 502, 503, 504].includes(response.status) || attempt === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
    if (!response?.ok) return reply({ error: payload?.error?.message || `Gemini returned HTTP ${response?.status || 502}.`, retryable: response?.status === 429 || (response?.status || 0) >= 500 }, response?.status === 429 ? 429 : 502);
    const raw = payload?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "";
    let parsed: any; try { parsed = JSON.parse(raw.replace(/^```json\s*/i, "").replace(/```$/, "").trim()); } catch { return reply({ error: "The AI response could not be read. Please try again." }, 502); }
    const seenNames = new Set<string>();
    const recipes = Array.isArray(parsed.recipes) ? parsed.recipes.slice(0, maxRecipes).filter((r: any) => {
      if (!r || typeof r.name !== "string" || !Array.isArray(r.ingredients) || r.ingredients.length < 2 || !Array.isArray(r.steps) || r.steps.length < 3) return false;
      const key = r.name.trim().toLowerCase();
      if (!key || seenNames.has(key)) return false;
      seenNames.add(key);
      return true;
    }).map((r: any) => {
      const normalizedIngredients = r.ingredients.map((x: unknown) => String(x || "").trim()).filter(Boolean).slice(0, 30);
      const amounts = Array.isArray(r.amounts) ? Array.from({ length: normalizedIngredients.length }, (_, i) => {
        const value = Number(r.amounts[i]);
        return r.amounts[i] !== null && r.amounts[i] !== undefined && Number.isFinite(value) && value >= 0 ? value : null;
      }) : Array(normalizedIngredients.length).fill(null);
      const units = Array.isArray(r.units) ? Array.from({ length: normalizedIngredients.length }, (_, i) => String(r.units[i] || "").slice(0, 24)) : Array(normalizedIngredients.length).fill("");
      return {
        ...r,
        name: r.name.trim().slice(0, 120),
        desc: String(r.desc || "Created from your available ingredients.").slice(0, 320),
        time: String(r.time || "20 min").slice(0, 40),
        difficulty: String(r.difficulty || "Easy").slice(0, 30),
        serves: Math.max(1, Math.min(12, Number(r.serves) || servings)),
        types: Array.isArray(r.types) ? r.types.map((x: unknown) => String(x).slice(0, 40)).slice(0, 6) : [],
        ingredients: normalizedIngredients,
        amounts,
        units,
        steps: r.steps.map((x: unknown) => String(x || "").trim()).filter(Boolean).slice(0, 10),
        onHandIngredients: Array.isArray(r.onHandIngredients) ? r.onHandIngredients.map((x: unknown) => String(x).slice(0, 80)).slice(0, 30) : [],
        missingIngredients: Array.isArray(r.missingIngredients) ? r.missingIngredients.map((x: unknown) => String(x).slice(0, 80)).slice(0, 30) : [],
        safety: String(r.safety || "").slice(0, 500),
      };
    }).filter((r: any) => r.ingredients.length >= 2 && r.steps.length >= 3) : [];
    if (["Dog", "Cat"].includes(category)) {
      const unsafe = recipes.filter((r: any) => JSON.stringify(r).toLowerCase().includes("xylitol") || safetyTerms.some(term => JSON.stringify(r.ingredients).toLowerCase().includes(term)));
      for (const r of unsafe) recipes.splice(recipes.indexOf(r), 1);
    }
    return reply({ recipes, message: String(parsed.message || (recipes.length < minRecipes ? `Only ${recipes.length} suitable recipe${recipes.length === 1 ? " was" : "s were"} found. Add another ingredient for more variety.` : "")), targetMinimum: minRecipes, targetMaximum: maxRecipes, returned: recipes.length });
  } catch (error) { console.error("create-recipes-from-ingredients failed:", error); return reply({ error: "Recipe creation had a server error. Please try again shortly." }, 500); }
});
