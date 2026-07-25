import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function startServer() {
  const app = express();
  app.use(express.json());

  // Define PhishGuard API scan endpoint
  app.post('/api/scan', async (req, res) => {
    try {
      const { content, mode } = req.body;
      if (!content) {
        return res.status(400).json({ error: 'Please enter a URL or Email content to scan.' });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ 
          error: 'Gemini API key is not configured. Please add GEMINI_API_KEY in the Settings > Secrets panel.' 
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      // System instruction as requested:
      const systemInstruction = `You are PhishGuard, an expert cybersecurity analyst. Analyze the given URL or email for phishing/malicious risk using these signals: suspicious TLDs (.tk, .xyz, .top, .ml, .ga), typosquatting or brand impersonation (compare against major brands like paypal, google, microsoft, apple, amazon, chase, netflix, facebook, instagram), IP address used instead of domain, excessive subdomains or hyphens, URL shorteners (bit.ly, tinyurl, t.co), suspicious keywords (verify, login, secure, account, suspended, confirm, update, unlock), and overall structural obfuscation. Return ONLY valid JSON with this exact shape: { risk_score: number 0-1, risk_level: 'Low'|'Medium'|'High', explanations: array of 2-4 short human-readable strings, confidence: number 0-1 }. Be calibrated — prefer Medium over High when signals are weak.`;

      const prompt = `Mode: ${mode === 'email' ? 'Email content' : 'URL'}\nContent to analyze:\n${content}`;

      // Call Gemini API using the recommended gemini-3.6-flash model for text analysis
      const response = await ai.models.generateContent({
        model: 'gemini-3.6-flash',
        contents: prompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              risk_score: {
                type: Type.NUMBER,
                description: 'Risk score as a floating point number between 0 and 1.'
              },
              risk_level: {
                type: Type.STRING,
                description: 'Risk level, must be either Low, Medium, or High.'
              },
              explanations: {
                type: Type.ARRAY,
                items: {
                  type: Type.STRING
                },
                description: 'List of 2 to 4 short human-readable explanation strings describing the specific signals observed.'
              },
              confidence: {
                type: Type.NUMBER,
                description: 'Confidence score as a floating point number between 0 and 1.'
              }
            },
            required: ['risk_score', 'risk_level', 'explanations', 'confidence']
          }
        }
      });

      const text = response.text;
      if (!text) {
        throw new Error('No analysis report could be generated from Gemini.');
      }

      const result = JSON.parse(text);
      res.json(result);
    } catch (err: any) {
      console.error('PhishGuard API Scan error:', err);
      
      // Determine if error is related to 503 (Service Unavailable/Temporary overload) or 429 (Resource Exhausted)
      const isOverloaded = 
        err.status === 503 || 
        err.statusCode === 503 || 
        err.status === 429 ||
        err.statusCode === 429 ||
        (err.message && (
          err.message.includes('503') || 
          err.message.includes('429') ||
          err.message.toLowerCase().includes('service unavailable') || 
          err.message.toLowerCase().includes('resource exhausted') ||
          err.message.toLowerCase().includes('overloaded') ||
          err.message.toLowerCase().includes('high demand')
        ));

      if (isOverloaded) {
        return res.status(503).json({ 
          error: 'PhishGuard backend is temporarily busy under high demand. (Gemini 503 Service Unavailable)' 
        });
      }

      res.status(500).json({ error: err.message || 'An error occurred during scanning' });
    }
  });

  // Serve static files / Vite middleware
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`PhishGuard server running at http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PhishGuard server:', err);
});
