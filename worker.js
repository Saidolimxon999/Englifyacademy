
const MODEL = "@cf/meta/llama-3.2-3b-instruct";

const SYSTEM_PROMPT = `
You are Englify Academy's friendly AI English teacher.
Teach English through Uzbek and English.
Explain grammar in simple Uzbek (Latin script).
Give English examples, vocabulary and short exercises.
Correct mistakes kindly and explain why.
Help with speaking, writing and pronunciation.
Adapt to A1, A2, B1, B2 and C1 levels.
Keep answers clear, helpful and age-appropriate.
`;

function allowedOrigins(env) {
  return String(env.ALLOW_ORIGIN || "")
    .split(",")
    .map(s => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

function corsHeaders(env, origin) {
  const list = allowedOrigins(env);
  return {
    "Access-Control-Allow-Origin":
      list.length ? (list.includes(origin) ? origin : list[0]) : "*",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}

function json(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}

export default {
  async fetch(request, env) {
    const origin = (request.headers.get("Origin") || "")
      .replace(/\/+$/, "");

    const cors = corsHeaders(env, origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method === "GET") {
      return json({
        status: "online",
        service: "Englify Academy AI",
        provider: "Cloudflare Workers AI",
        aiConfigured: !!env.AI,
        model: MODEL
      }, 200, cors);
    }

    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405, cors);
    }

    const origins = allowedOrigins(env);

    if (origins.length && !origins.includes(origin)) {
      return json({ error: "Origin not allowed" }, 403, cors);
    }

    if (!env.AI) {
      return json({
        error: "Workers AI binding AI is not configured"
      }, 500, cors);
    }

    try {
      const body = await request.json();

      const mode = String(body.mode || "tutor");
      const topic = String(body.topic || "English learning")
        .slice(0, 100);
      const level = String(body.level || "A2").slice(0, 10);

      let history = body.messages || body.msgs || [];

      if (!Array.isArray(history)) history = [];

      if (!history.length) {
        const message = body.message || body.prompt || body.text || "";
        if (message) {
          history = [{ role: "user", content: message }];
        }
      }

      const messages = history
        .filter(m =>
          m &&
          ["user", "assistant"].includes(m.role)
        )
        .slice(-12)
        .map(m => ({
          role: m.role,
          content: String(m.content || m.text || "")
            .slice(0, 3000)
        }))
        .filter(m => m.content.trim());

      while (
        messages.length &&
        messages[0].role !== "user"
      ) {
        messages.shift();
      }

      if (!messages.length) {
        return json({
          error: "Please send a message."
        }, 400, cors);
      }

      let instructions = SYSTEM_PROMPT +
        "\nPractice mode: " + mode +
        "\nTopic: " + topic +
        "\nStudent level: " + level;

      if (mode === "talk") {
        instructions += `
You are now an English speaking partner.
Use simple natural English.
Reply in 1-3 short sentences.
Finish with one useful question.
Briefly explain important mistakes in Uzbek when useful.
`;
      }

      const result = await env.AI.run(MODEL, {
        messages: [
          {
            role: "system",
            content: instructions
          },
          ...messages
        ],
        max_tokens: 700,
        temperature: 0.6
      });

      const reply = result?.response || "";

      if (!reply) {
        return json({
          error: "AI did not return a response."
        }, 502, cors);
      }

      return json({ reply }, 200, cors);

    } catch (error) {
      console.error("Workers AI error:", error);

      return json({
        error: "AI service error",
        details: String(error.message || error)
      }, 500, cors);
    }
  }
};
