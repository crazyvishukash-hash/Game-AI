export async function POST(request) {
  try {
    const body = await request.json();

    const apiKey = process.env.OPENROUTER_API_KEY;
    const model =
      process.env.OPENROUTER_MODEL || "cognitivecomputations/dolphin3.0-mistral-24b";

    if (!apiKey) {
      return new Response(JSON.stringify({ error: "Missing OPENROUTER_API_KEY" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    const { player_text, stats, flags, scene_id, recent, memory } = body || {};

    const stateText = `
Scene: ${scene_id || "unknown"}
Stats: affection=${stats?.affection ?? 0}, trust=${stats?.trust ?? 0}, dimming=${stats?.dimming ?? 50}
Flags: ${JSON.stringify(flags || {})}
Memory: ${(memory || []).slice(0, 12).join(" | ")}
Recent: ${JSON.stringify((recent || []).slice(-8))}
Player: ${player_text || ""}
`.trim();

    // ---- JUDGE (strict JSON) ----
    const judgePrompt = `
Return ONLY valid JSON. No prose. No markdown.
JSON schema:
{
 "relationship_delta":{"affection":int,"trust":int},
 "dimming_delta":int,
 "unlocks":[string],
 "blocks":[string],
 "narrative_tags":[string]
}

Rules:
- Romance/flirting allowed, but avoid explicit sex details.
- If user pushes explicit sex content, set blocks=["too_explicit"] and reduce trust.

Context:
${stateText}
`.trim();

    const judgeResp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://yourgame.example",
        "X-Title": "LuminaraVN",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "You output only valid JSON." },
          { role: "user", content: judgePrompt },
        ],
        temperature: 0.2,
      }),
    });

    const judgeData = await judgeResp.json();
    const judgeText = judgeData?.choices?.[0]?.message?.content || "{}";

    let judge;
    try {
      judge = JSON.parse(judgeText);
    } catch {
      judge = {
        relationship_delta: { affection: 0, trust: 0 },
        dimming_delta: 0,
        unlocks: [],
        blocks: ["invalid_json_judge"],
        narrative_tags: [],
      };
    }

    // ---- RESPONDER (strict JSON) ----
    const responderPrompt = `
You are Eira in a 1920s-ish city where magic fades as belief fades.
Stay in-character. Be emotionally real. Romantic tension allowed but avoid explicit sex details.

Return JSON ONLY:
{"text":"...","expression":"neutral|smile|blush|sad|angry"}

Context:
${stateText}

Judge tags: ${JSON.stringify(judge.narrative_tags || [])}
Judge blocks: ${JSON.stringify(judge.blocks || [])}
`.trim();

    const responderResp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://yourgame.example",
        "X-Title": "LuminaraVN",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "You output only valid JSON." },
          { role: "user", content: responderPrompt },
        ],
        temperature: 0.8,
      }),
    });

    const responderData = await responderResp.json();
    const responderText = responderData?.choices?.[0]?.message?.content || "{}";

    let responder;
    try {
      responder = JSON.parse(responderText);
    } catch {
      responder = {
        text: "…(She hesitates, as if the air itself is deciding what to allow.)",
        expression: "neutral",
      };
      judge.blocks = Array.from(new Set([...(judge.blocks || []), "invalid_json_responder"]));
    }

    return new Response(JSON.stringify({ judge, responder, memory_updates: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
