// Use It Up V11: AI recipe creator
// Supabase secrets required: GEMINI_API_KEY
// Optional secret: GEMINI_MODEL (defaults to gemini-2.5-flash)
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond({ error: "Method not allowed." }, 405);

  try {
    const auth = req.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return respond({ error: "Please sign in first." }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const key = Deno.env.get("GEMINI_API_KEY");
    if (!url || !anon) return respond({ error: "Supabase function environment is incomplete." }, 500);
    if (!key) return respond({ error: "The secure Gemini API key is missing from Supabase secrets." }, 503);

    const supabase = createClient(url, anon, {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false },
    });
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) return respond({ error: "Your session has expired. Please sign in again." }, 401);

    const body = await req.json();
    const ingredients = Array.isArray(body.ingredients)
      ? body.ingredients.map((v: unknown) => String(v).trim()).filter(Boolean).slice(0, 40)
      : [];
    if (!ingredients.length) return respond({ error: "Enter at least one ingredient." }, 400);

    const category = String(body.category || "all").slice(0, 60);
    const servings = Math.max(1, Math.min(12, Number(body.servings) || 2));
    const minRecipes = Math.max(5, Math.min(8, Number(body.minRecipes) || 5));
    const maxRecipes = Math.max(minRecipes, Math.min(8, Number(body.maxRecipes) || 8));
    const model = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";

    const prompt = `You are the recipe creator for Use It Up, an Australian household food-saving app.
Create between ${minRecipes} and ${maxRecipes} genuinely distinct, sensible recipes if that many suitable recipes can be made from or sensibly adapted to the supplied ingredients. Five is the target minimum, but NEVER pad the list with implausible, repetitive, unsafe or unpleasant combinations. If fewer than five genuinely suitable recipes exist, return only the suitable ones and explain why in message.

User ingredients (the only items the user claims to have): ${JSON.stringify(ingredients)}
Dietary/category filter: ${category}
Servings: ${servings}
Locale: Australian English, metric units.

Rules:
- Distinguish ingredients on hand from missing ingredients. Never imply missing items are already in the kitchen.
- Use the supplied ingredients meaningfully. Vary cuisine, cooking method and dish type across suggestions.
- Every recipe must be practical, coherent and realistically cookable in a home kitchen.
- Provide exact quantities, metric units, preparation/cooking time, servings, and 3–8 clear numbered steps.
- Provide ingredient names separately from amounts and units arrays, with matching indexes.
- Respect category filters strictly: vegan means no animal products; vegetarian means no meat/fish; dairy-free and gluten-free must be suitable. If category is Baby, Dog or Cat, only return that category and apply extra safety rules.
- Baby food: age-appropriate texture and allergen cautions; no honey under 12 months; include choking safety where relevant.
- Dog/cat treats are occasional treats only, not complete diets. Never include onion, garlic, chocolate, grapes, raisins, xylitol, alcohol, macadamias, cooked bones or unsafe seasonings.
- Do not make medical, nutrition or weight-loss claims. Do not claim food is safe past a use-by date.
- Use Australian names such as capsicum, coriander, spring onions, plain flour, thickened cream and beef mince.
- Missing ingredients must be in missingIngredients, not in the on-hand ingredient list.
- If no sensible recipe is possible, return an empty recipes array and a helpful message.
Return JSON only in this exact structure:
{"recipes":[{"name":"...","desc":"...","time":"25 min","difficulty":"Easy","serves":${servings},"types":["Easy"],"emoji":"🍲","ingredients":["tomato","chickpeas"],"amounts":[400,1],"units":["g","can"],"steps":["..."],"missingIngredients":["onion"],"safety":""}],"message":""}`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.72, maxOutputTokens: 7000 },
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = payload?.error?.message || `Gemini returned HTTP ${response.status}.`;
      return respond({ error: msg, retryable: response.status === 429 || response.status >= 500 }, response.status === 429 ? 429 : 502);
    }
    const text = payload?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "";
    let parsed: any;
    try { parsed = JSON.parse(text.replace(/^```json\s*/i, "").replace(/```$/, "").trim()); }
    catch { return respond({ error: "The AI response could not be read. Please try again." }, 502); }

    const recipes = Array.isArray(parsed.recipes) ? parsed.recipes.slice(0, maxRecipes).filter((r: any) =>
      r && typeof r.name === "string" && Array.isArray(r.ingredients) && r.ingredients.length >= 2 &&
      Array.isArray(r.steps) && r.steps.length >= 3 &&
      Array.isArray(r.amounts) && Array.isArray(r.units)
    ) : [];
    return respond({
      recipes,
      message: String(parsed.message || (recipes.length < minRecipes
        ? `Only ${recipes.length} sensible options were found for this ingredient combination. Try adding another ingredient for more variety.`
        : "")),
      targetMinimum: minRecipes,
      returned: recipes.length,
    });
  } catch (error) {
    console.error("create-recipes-from-ingredients failed:", error);
    return respond({ error: "Recipe creation had a server error. Please try again shortly." }, 500);
  }
});
