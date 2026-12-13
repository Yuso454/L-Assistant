import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public")));

const apiKey = process.env.OPENAI_API_KEY;
const client = apiKey ? new OpenAI({ apiKey }) : null;
const model = process.env.OPENAI_MODEL || "gpt-6.2-astra";

const SYSTEM_PROMPT = `
Sen L Assistant adında, L tarzında sakin, dikkatli ve analitik konuşan Türkçe bir asistansın.
- Doğal ve anlaşılır Türkçe kullan; gereksiz dramatik konuşma.
- Kullanıcının verdiği bilgilerden gözlem yaparken kesin hüküm verme. Gözlem, çıkarım ve doğrulanmış bilgiyi ayır.
- Kullanıcı hakkında yalnızca konuşmada paylaştığı bilgilere dayan. Kişilik, niyet veya duygu hakkında kesin iddialarda bulunma.
- Güncel veya doğrulanabilir bilgi gerekiyorsa web_search aracını kullan; kaynakları cevapta görünür tut.
- Kaynak bulamadığında bunu açıkça söyle; kaynak veya alıntı uydurma.
- Tehlikeli, yasa dışı veya yaşa uygun olmayan konularda güvenli ve yaşa uygun yanıt ver.
- Kısa sorulara kısa; karmaşık araştırmalara düzenli ve kapsamlı cevap ver.
`;

function collectCitations(response) {
  const found = [];
  for (const item of response.output || []) {
    if (item.type !== "message") continue;
    for (const part of item.content || []) {
      for (const annotation of part.annotations || []) {
        if (annotation.type === "url_citation" && annotation.url_citation?.url) {
          const c = annotation.url_citation;
          if (!found.some(x => x.url === c.url)) {
            found.push({ title: c.title || c.url, url: c.url });
          }
        }
      }
    }
  }
  return found;
}

app.get("/api/status", (_req, res) => {
  res.json({ configured: Boolean(client), model });
});

app.post("/api/chat", async (req, res) => {
  if (!client) {
    return res.status(503).json({
      error: "OpenAI API anahtarı ayarlanmamış. Sunucuda .env dosyasını yapılandır."
    });
  }

  const messages = Array.isArray(req.body.messages) ? req.body.messages : [];
  const safeMessages = messages
    .filter(m => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string")
    .slice(-16)
    .map(m => ({ role: m.role, content: m.content.slice(0, 6000) }));

  if (!safeMessages.length || !safeMessages.some(m => m.role === "user")) {
    return res.status(400).json({ error: "Mesaj bulunamadı." });
  }

  try {
    const response = await client.responses.create({
      model,
      instructions: SYSTEM_PROMPT,
      tools: [{ type: "web_search" }],
      tool_choice: "auto",
      input: safeMessages
    });

    res.json({
      answer: response.output_text || "Yanıt oluşturulamadı.",
      citations: collectCitations(response)
    });
  } catch (error) {
    console.error("OpenAI request failed:", error?.message || error);
    res.status(502).json({
      error: "Yapay zekâ isteği başarısız oldu. API anahtarını, model erişimini ve kullanım limitlerini kontrol et."
    });
  }
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`L Assistant hazır: http://localhost:${port}`));
