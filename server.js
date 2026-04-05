require('dotenv').config();
const express = require('express');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json({ limit: '10mb' }));

const PORT = process.env.PORT || 3001;

// ─── Health Check ─────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({ status: 'running', message: 'AI Hanuman Pro Backend' });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// ─── Main Chat Endpoint ───────────────────────────────────────────────────────
app.post('/chat', async (req, res) => {
  const { model, messages, systemPrompt, image, provider } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array required' });
  }

  try {
    if (provider === 'anthropic' || model?.startsWith('claude')) {
      await handleClaude(req, res, { model, messages, systemPrompt, image });
    } else {
      await handleOpenAI(req, res, { model, messages, systemPrompt, image });
    }
  } catch (err) {
    console.error('Chat error:', err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message || 'Server error' });
    }
  }
});

// ─── OpenAI Handler ───────────────────────────────────────────────────────────
async function handleOpenAI(req, res, { model, messages, systemPrompt, image }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'OpenAI API key not configured on server' });

  const sysMsg = { role: 'system', content: systemPrompt || 'You are AI Hanuman Pro, a helpful assistant.' };

  // Handle image
  const formattedMsgs = messages.map((m, i) => {
    if (image && i === messages.length - 1 && m.role === 'user') {
      return {
        role: 'user',
        content: [
          { type: 'text', text: typeof m.content === 'string' ? m.content : 'What is in this image?' },
          { type: 'image_url', image_url: { url: image } }
        ]
      };
    }
    return { role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content };
  });

  const body = {
    model: model || 'gpt-4o',
    messages: [sysMsg, ...formattedMsgs],
    max_tokens: 4096,
    temperature: 0.7,
    stream: true
  };

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    return res.status(response.status).json({ error: err.error?.message || `OpenAI error ${response.status}` });
  }

  // Stream back to client
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value);
    res.write(chunk);
  }
  res.end();
}

// ─── Claude Handler ───────────────────────────────────────────────────────────
async function handleClaude(req, res, { model, messages, systemPrompt, image }) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'Anthropic API key not configured on server' });

  const claudeMsgs = messages.map((m, i) => {
    if (image && i === messages.length - 1 && m.role === 'user') {
      const base64 = image.includes(',') ? image.split(',')[1] : image;
      const mediaType = image.startsWith('data:image/png') ? 'image/png' : 'image/jpeg';
      return {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: base64 } },
          { type: 'text', text: typeof m.content === 'string' ? m.content : 'What is in this image?' }
        ]
      };
    }
    return {
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content)
    };
  });

  const body = {
    model: model || 'claude-3-5-sonnet-20241022',
    max_tokens: 4096,
    system: systemPrompt || 'You are AI Hanuman Pro, a helpful assistant.',
    messages: claudeMsgs
  };

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    return res.status(response.status).json({ error: err.error?.message || `Claude error ${response.status}` });
  }

  const data = await response.json();
  const text = data.content?.[0]?.text || 'No response';
  res.json({ reply: text });
}

app.listen(PORT, () => {
  console.log(`AI Hanuman Backend running on port ${PORT}`);
});
