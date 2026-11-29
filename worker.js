// ENGLIFY ACADEMY — OpenAI Cloudflare Worker (fixed)

function allowedOrigins(env) {
  return String(env.ALLOW_ORIGIN || "")
    .split(",")
    .map(s => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

const corsHeaders = (env, origin) => {
  const list = allowedOrigins(env);
  let allow = "*";
  if (list.length) {
    allow = list.includes(origin) ? origin : list[0];
  }
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
};

function json(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

const SYSTEM_PROMPT = `
You are Englify Academy's friendly AI English teacher.
You teach English to Uzbek-speaking learners.
Explain grammar in simple Uzbek (Latin script).
Give clear English examples, vocabulary and exercises.
Correct mistakes kindly and encourage the learner.
Keep answers age-appropriate and safe.
`;

export default {
  async fetch(request, env) {
    const origin = (request.headers.get("Origin") || "").replace(/\/+$/, "");
    const cors = corsHeaders(env, origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method === "GET") {
      return json({
        status: "online",
        service: "Englify Academy AI",
        provider: "OpenAI",
        keyConfigured: !!env.OPENAI_API_KEY,
        model: env.MODEL || "gpt-5-mini"
      }, 200, cors);
    }

    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405, cors);
    }

    const list = allowedOrigins(env);
    if (list.length && !list.includes(origin)) {
      return json({
        error: "forbidden",
        details: `Origin not allowed: ${origin || "(none)"}`
      }, 403, cors);
    }

    if (!env.OPENAI_API_KEY) {
      return json({ error: "OPENAI_API_KEY is not configured" }, 500, cors);
    }

    try {
      const body = await request.json();

      let messages = body.messages || body.msgs || [];
      if (!Array.isArray(messages)) messages = [];

      if (!messages.length) {
        const message = body.message || body.prompt || body.text || "";
        if (message) messages = [{ role: "user", content: message }];
      }

      const input = messages
        .filter(m => m && ["user", "assistant"].includes(m.role))
        .slice(-16)
        .map(m => ({
          role: m.role,
          content: String(m.content || m.text || "").slice(0, 3000)
        }))
        .filter(m => m.content.trim());

      while (input.length && input[0].role !== "user") {
        input.shift();
      }

      if (!input.length) {
        return json({ error: "Please send a message." }, 400, cors);
      }

      const topic = String(body.topic || "free talk")
        .replace(/["\n]/g, " ")
        .slice(0, 80);

      const level = String(body.level || "A2").slice(0, 10);

      const instructions = body.mode === "talk"
        ? `${SYSTEM_PROMPT}
You are now an English speaking partner.
Topic: ${topic}.
Student level: ${level}.
Use simple natural English.
Reply in 1-3 short sentences and finish with one question.
If useful, explain a mistake briefly in Uzbek.`
        : SYSTEM_PROMPT;

      const model = env.MODEL || "gpt-5-mini";

      const payload = {
        model,
        instructions,
        input,
        max_output_tokens: 2000
      };

      // Reasoning models (gpt-5, o-series) spend tokens on thinking.
      if (/^(gpt-5|o\d)/.test(model)) {
        payload.reasoning = { effort: "low" };
      }

      const response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${String(env.OPENAI_API_KEY).trim()}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      const result = await response.json();

      if (!response.ok) {
        console.error("OpenAI error:", response.status, JSON.stringify(result));
        return json({
          error: "OpenAI API error",
          details: result.error?.message || "Request failed"
        }, response.status, cors);
      }

      const reply = result.output_text ||
        (result.output || [])
          .flatMap(item => item.content || [])
          .filter(item => item.type === "output_text")
          .map(item => item.text)
          .join("\n");

      if (!reply) {
        console.error("Empty reply:", JSON.stringify(result));
        return json({
          error: "Empty AI response",
          details: result.incomplete_details?.reason || "No text returned"
        }, 502, cors);
      }

      return json({ reply }, 200, cors);

    } catch (error) {
      console.error(error);
      return json({
        error: "Server error",
        details: String(error && error.message || error)
      }, 500, cors);
    }
  }
};
        
