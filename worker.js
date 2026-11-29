
// ENGLIFY ACADEMY — OpenAI Cloudflare Worker

const corsHeaders = (env) => ({
  "Access-Control-Allow-Origin": env.ALLOW_ORIGIN || "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Vary": "Origin"
});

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
    const cors = corsHeaders(env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method === "GET") {
      return json({
        status: "online",
        service: "Englify Academy AI",
        provider: "OpenAI"
      }, 200, cors);
    }

    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405, cors);
    }

    const origin = request.headers.get("Origin");

    if (env.ALLOW_ORIGIN && origin !== env.ALLOW_ORIGIN) {
      return json({ error: "forbidden" }, 403, cors);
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
        if (message) {
          messages = [{ role: "user", content: message }];
        }
      }

      const input = messages
        .filter(m =>
          m &&
          ["user", "assistant"].includes(m.role)
        )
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

      const level = String(body.level || "A2")
        .slice(0, 10);

      const instructions = body.mode === "talk"
        ? `${SYSTEM_PROMPT}
You are now an English speaking partner.
Topic: ${topic}.
Student level: ${level}.
Use simple natural English.
Reply in 1-3 short sentences and finish with one question.
If useful, explain a mistake briefly in Uzbek.`
        : SYSTEM_PROMPT;

      const response = await fetch(
        "https://api.openai.com/v1/responses",
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: env.MODEL || "gpt-5.5",
            instructions,
            input,
            max_output_tokens: 500
          })
        }
      );

      const result = await response.json();

      if (!response.ok) {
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
        return json({ error: "Empty AI response" }, 502, cors);
      }

      return json({ reply }, 200, cors);

    } catch (error) {
      return json({
        error: "Server error",
        details: "Please try again."
      }, 500, cors);
    }
  }
};
