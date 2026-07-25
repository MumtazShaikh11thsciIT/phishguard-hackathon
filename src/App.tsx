import React, { useState, useEffect } from 'react';
import { 
  Shield, 
  ShieldAlert, 
  ShieldCheck, 
  AlertTriangle, 
  Loader2, 
  History, 
  Trash2, 
  Globe, 
  Mail, 
  Info,
  CheckCircle2,
  ExternalLink,
  ArrowRight,
  Sparkles
} from 'lucide-react';

// Type definitions for Scan Result
interface ScanResult {
  risk_score: number; // 0 to 1
  risk_level: 'Low' | 'Medium' | 'High';
  explanations: string[];
  confidence: number; // 0 to 1
}

// Type definitions for stored Scans
interface ScanHistoryItem {
  id: string;
  timestamp: number;
  mode: 'url' | 'email';
  content: string;
  result: ScanResult;
}

const SAMPLE_TEMPLATES = {
  url: [
    {
      label: '⚠️ Suspicious Phishing URL',
      content: 'http://secure-login-chase-update.xyz/verify-account/auth.php',
    },
    {
      label: '⚠️ Shortened Obfuscated URL',
      content: 'http://bit.ly/secure-verify-paypal-login',
    },
    {
      label: '✅ Safe Official URL',
      content: 'https://www.google.com/accounts/state',
    }
  ],
  email: [
    {
      label: '⚠️ Urgent Account Suspended Phishing',
      content: 'Subject: URGENT: Your Netflix account has been suspended!\n\nDear customer,\nWe detected suspicious activity on your membership account. Please login immediately to update your payment information and verify your identity at http://netflix-secure-login-billing.ml/signin\n\nIf you do not update within 24 hours, your account will be permanently closed.\n\nThank you,\nNetflix Security Team',
    },
    {
      label: '⚠️ Suspicious Login Request',
      content: 'From: support@amazon-verify-login-system.top\nSubject: Account Verification Needed\n\nYour Amazon order cannot be shipped. Please verify your identity immediately to unlock your Amazon account. Click the secure portal below to secure your credentials:\nhttp://amazon-account-portal.xyz/secure',
    },
    {
      label: '✅ Safe Business Email',
      content: 'Subject: Project Updates & Review Notes\n\nHi Sarah,\n\nI hope you are doing well. Please find the attached slide deck for our quarterly project review meeting tomorrow at 10:00 AM. Let me know if you would like to make any additions or changes before we present.\n\nBest regards,\nMark Henderson\nProduct Manager',
    }
  ]
};

export default function App() {
  const [mode, setMode] = useState<'url' | 'email'>('url');
  const [content, setContent] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ScanHistoryItem[]>([]);
  const [retryAttempt, setRetryAttempt] = useState<number>(0);

  // Load history from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem('phishguard_scans');
      if (stored) {
        setHistory(JSON.parse(stored));
      }
    } catch (e) {
      console.error('Failed to load scan history:', e);
    }
  }, []);

  // Save scan to history
  const saveToHistory = (newResult: ScanResult, textContent: string, scanMode: 'url' | 'email') => {
    const newItem: ScanHistoryItem = {
      id: Math.random().toString(36).substring(2, 9),
      timestamp: Date.now(),
      mode: scanMode,
      content: textContent,
      result: newResult
    };

    setHistory(prev => {
      // Avoid exact duplicates at the very top
      if (prev.length > 0 && prev[0].content.trim() === textContent.trim()) {
        return prev;
      }
      const updated = [newItem, ...prev.filter(item => item.content.trim() !== textContent.trim())].slice(0, 5);
      localStorage.setItem('phishguard_scans', JSON.stringify(updated));
      return updated;
    });
  };

  // Clear history
  const clearHistory = () => {
    setHistory([]);
    localStorage.removeItem('phishguard_scans');
  };

  // Delete single history item
  const deleteHistoryItem = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setHistory(prev => {
      const updated = prev.filter(item => item.id !== id);
      localStorage.setItem('phishguard_scans', JSON.stringify(updated));
      return updated;
    });
  };

  // Trigger scan API call with automatic 503 retry logic
  const handleScan = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!content.trim()) {
      setError('Please enter a URL or Email content to scan.');
      return;
    }

    setIsScanning(true);
    setResult(null);
    setError(null);
    setRetryAttempt(0);

    const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    const maxRetries = 3;
    let attempt = 0;

    while (true) {
      try {
        const response = await fetch('/api/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: content.trim(), mode })
        });

        // Parse content safely
        const contentType = response.headers.get('content-type');
        let data: any = null;
        if (contentType && contentType.includes('application/json')) {
          data = await response.json();
        } else {
          const rawText = await response.text();
          throw new Error(rawText || 'The server returned an invalid response.');
        }

        // Detect if the error is 503 Service Unavailable or equivalent overloading
        const is503 = 
          response.status === 503 || 
          (data && data.error && (
            data.error.includes('503') || 
            data.error.toLowerCase().includes('service unavailable') || 
            data.error.toLowerCase().includes('overloaded') ||
            data.error.toLowerCase().includes('resource exhausted') ||
            data.error.toLowerCase().includes('high demand')
          ));

        if (is503) {
          if (attempt < maxRetries) {
            attempt++;
            setRetryAttempt(attempt);
            await delay(2000); // 2 second delay between each retry
            continue; // Retry fetch
          } else {
            // Friendly error message after all 3 retries fail
            throw new Error('PhishGuard servers are busy right now. Please try again in a few seconds.');
          }
        }

        if (!response.ok) {
          throw new Error(data?.error || 'The server returned an error during scanning.');
        }

        // Successfully completed scan
        setResult(data);
        saveToHistory(data, content.trim(), mode);
        break; // Exit while loop
      } catch (err: any) {
        // If we caught an exception, check if it contains a 503/busy signature to retry
        const is503ErrorMsg = err.message && (
          err.message.includes('503') || 
          err.message.toLowerCase().includes('service unavailable') || 
          err.message.toLowerCase().includes('overloaded') ||
          err.message.toLowerCase().includes('resource exhausted') ||
          err.message.toLowerCase().includes('high demand')
        );

        if (is503ErrorMsg && attempt < maxRetries) {
          attempt++;
          setRetryAttempt(attempt);
          await delay(2000);
          continue;
        }

        // Exhausted retries for a 503 error
        if (is503ErrorMsg) {
          setError('PhishGuard servers are busy right now. Please try again in a few seconds.');
        } else {
          setError(err.message || 'Scan failed. Please verify your connection or Gemini API key configuration.');
        }
        console.error('Scan failed after attempts:', err);
        break;
      }
    }

    setIsScanning(false);
    setRetryAttempt(0);
  };

  // Load template helper
  const loadTemplate = (text: string) => {
    setContent(text);
    setResult(null);
    setError(null);
  };

  // Click history item helper
  const selectHistoryItem = (item: ScanHistoryItem) => {
    setMode(item.mode);
    setContent(item.content);
    setResult(item.result);
    setError(null);
  };

  // Badge helpers
  const getRiskColor = (level: 'Low' | 'Medium' | 'High') => {
    switch (level) {
      case 'High':
        return {
          bg: 'bg-red-500/10 border-red-500/20 text-red-400',
          badge: 'bg-red-500 text-white',
          text: 'text-red-400',
          border: 'border-red-500/30',
          fill: 'bg-red-500',
          icon: <ShieldAlert className="w-6 h-6 text-red-400 animate-pulse" />
        };
      case 'Medium':
        return {
          bg: 'bg-amber-500/10 border-amber-500/20 text-amber-400',
          badge: 'bg-amber-500 text-slate-950',
          text: 'text-amber-400',
          border: 'border-amber-500/30',
          fill: 'bg-amber-500',
          icon: <AlertTriangle className="w-6 h-6 text-amber-400 animate-pulse" />
        };
      case 'Low':
      default:
        return {
          bg: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400',
          badge: 'bg-emerald-500 text-slate-950',
          text: 'text-emerald-400',
          border: 'border-emerald-500/30',
          fill: 'bg-emerald-500',
          icon: <ShieldCheck className="w-6 h-6 text-emerald-400" />
        };
    }
  };

  const activeTheme = result ? getRiskColor(result.risk_level) : null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between selection:bg-sky-500/30 font-sans antialiased">
      {/* Top Header Glow */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-64 bg-gradient-to-b from-sky-500/5 to-transparent blur-3xl pointer-events-none -z-10" />

      {/* Main Container */}
      <main className="flex-1 w-full max-w-3xl mx-auto px-4 py-8 md:py-12">
        {/* Title / Logo Area */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-sky-400 mb-4 shadow-sm">
            <Shield className="w-4 h-4 text-sky-400" />
            <span className="text-xs font-semibold uppercase tracking-wider">AI Cybersecurity Guard</span>
          </div>
          <h1 id="app-title" className="text-3xl md:text-4xl font-extrabold tracking-tight text-white mb-2">
            🛡 PhishGuard Web Scanner
          </h1>
          <p className="text-slate-400 text-sm max-w-lg mx-auto leading-relaxed">
            Verify suspicious links, domains, or email copy in real-time. Instantly spot social engineering tactics and deceptive signals.
          </p>
        </div>

        {/* Console / Interface Card */}
        <div id="scanner-card" className="bg-slate-900 border border-slate-800 rounded-xl p-5 md:p-6 shadow-xl mb-6">
          
          {/* Tabs Selector */}
          <div className="flex bg-slate-950 p-1 rounded-lg border border-slate-800/80 mb-5">
            <button
              id="tab-url"
              type="button"
              onClick={() => {
                setMode('url');
                setContent('');
                setResult(null);
                setError(null);
              }}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-md text-sm font-semibold transition-all duration-200 ${
                mode === 'url'
                  ? 'bg-slate-900 text-sky-400 border border-slate-800/60 shadow-md'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Globe className="w-4 h-4" />
              URL Scanner
            </button>
            <button
              id="tab-email"
              type="button"
              onClick={() => {
                setMode('email');
                setContent('');
                setResult(null);
                setError(null);
              }}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-md text-sm font-semibold transition-all duration-200 ${
                mode === 'email'
                  ? 'bg-slate-900 text-sky-400 border border-slate-800/60 shadow-md'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Mail className="w-4 h-4" />
              Email Body Analysis
            </button>
          </div>

          {/* Form */}
          <form onSubmit={handleScan} className="space-y-4">
            <div>
              <label htmlFor="scan-input" className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                {mode === 'url' ? 'Paste Suspicious URL Link' : 'Paste Full Suspicious Email Content'}
              </label>
              
              <div className="relative">
                <textarea
                  id="scan-input"
                  rows={mode === 'url' ? 3 : 6}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={
                    mode === 'url'
                      ? 'e.g. http://paypal-secure-update-login.ml/verify-account/auth.php'
                      : 'e.g. Subject: Urgent Payment Required\n\nDear User, please login immediately to confirm your password status at http://...'
                  }
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3.5 text-slate-100 placeholder-slate-600 text-sm md:text-base focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-colors leading-relaxed resize-none font-mono"
                  disabled={isScanning}
                />
                
                {content && (
                  <button
                    type="button"
                    onClick={() => setContent('')}
                    className="absolute top-2.5 right-2.5 text-xs px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Quick Presets / Templates */}
            <div className="border-t border-slate-800/60 pt-3.5">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider block mb-2">
                Click a suspicious sample to test:
              </span>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_TEMPLATES[mode].map((tmpl, idx) => (
                  <button
                    id={`preset-${mode}-${idx}`}
                    key={idx}
                    type="button"
                    onClick={() => loadTemplate(tmpl.content)}
                    className="text-xs bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 px-3 py-1.5 rounded-md transition text-left max-w-xs truncate font-medium cursor-pointer"
                  >
                    {tmpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scanning Feedback & Button */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pt-2">
              <div className="text-xs text-slate-500 leading-relaxed flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Powered by advanced heuristic signal evaluation.</span>
              </div>
              
              <button
                id="btn-scan"
                type="submit"
                disabled={isScanning || !content.trim()}
                className="w-full sm:w-auto px-6 py-3 bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 text-white disabled:text-slate-500 font-semibold rounded-lg shadow-md transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
              >
                {isScanning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {retryAttempt > 0 ? `Retrying (${retryAttempt}/3)...` : 'Analyzing...'}
                  </>
                ) : (
                  <>
                    <Shield className="w-4 h-4" />
                    Scan Now
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Loading Indicator Overlay/State */}
          {isScanning && (
            <div id="scanning-indicator" className="mt-6 p-6 border border-slate-800 bg-slate-950/40 rounded-lg flex flex-col items-center justify-center space-y-3">
              <div className="relative flex items-center justify-center">
                <div className="w-12 h-12 border-4 border-sky-500/20 border-t-sky-500 rounded-full animate-spin" />
                <Shield className="w-5 h-5 text-sky-400 absolute animate-pulse" />
              </div>
              <p className="text-slate-300 font-semibold text-sm">
                {retryAttempt > 0 ? `Server busy, retrying... (attempt ${retryAttempt} of 3)` : 'Analyzing security signals...'}
              </p>
              <p className="text-xs text-slate-500 text-center max-w-md">
                {retryAttempt > 0 
                  ? 'PhishGuard is attempting to establish a connection with the cybersecurity analytical cluster. Please stay on this page.'
                  : 'Comparing structural details, potential brand spoofing, domain age indicators, and linguistic urgencies via PhishGuard Core.'}
              </p>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div id="error-message" className="mt-6 p-4 bg-red-500/10 border border-red-500/30 text-red-400 rounded-lg text-sm flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Scan Error</p>
                <p className="text-slate-300 mt-1">{error}</p>
              </div>
            </div>
          )}

          {/* Scan Results Card */}
          {result && activeTheme && (
            <div id="scan-results" className={`mt-6 border ${activeTheme.border} bg-slate-950/40 rounded-lg p-5`}>
              {/* Result Header */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800 pb-4 mb-4">
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${activeTheme.bg}`}>
                    {activeTheme.icon}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Threat Assessment</span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase ${activeTheme.bg} border ${activeTheme.border}`}>
                        {result.risk_level} Risk
                      </span>
                    </div>
                    <h3 className="text-lg font-extrabold text-white mt-0.5">
                      {result.risk_level === 'High' && '🛑 MALICIOUS DETECTED'}
                      {result.risk_level === 'Medium' && '⚠️ SUSPICIOUS WARNING'}
                      {result.risk_level === 'Low' && '🟢 SECURE / UNBIASED'}
                    </h3>
                  </div>
                </div>

                {/* Score badge */}
                <div className="text-right sm:text-right flex sm:flex-col items-center sm:items-end justify-between sm:justify-center">
                  <span className="text-xs text-slate-400 font-semibold uppercase sm:block">Risk Score</span>
                  <span className={`text-2xl font-black ${activeTheme.text}`}>
                    {Math.round(result.risk_score * 100)}%
                  </span>
                </div>
              </div>

              {/* Progress/Gauge indicator */}
              <div className="mb-5">
                <div className="h-2 bg-slate-900 rounded-full overflow-hidden flex">
                  <div 
                    className={`h-full ${activeTheme.fill} transition-all duration-500`}
                    style={{ width: `${result.risk_score * 100}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-500 mt-1.5 font-medium">
                  <span>Safe (0%)</span>
                  <span>Moderate</span>
                  <span>Extreme Risk (100%)</span>
                </div>
              </div>

              {/* Reasons Why (Explanations) */}
              <div className="mb-5">
                <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                  Why is this risky?
                </h4>
                {result.explanations && result.explanations.length > 0 ? (
                  <ul className="space-y-2.5">
                    {result.explanations.map((exp, idx) => (
                      <li key={idx} className="text-sm text-slate-300 flex items-start gap-2.5 leading-relaxed">
                        <span className={`w-1.5 h-1.5 rounded-full ${activeTheme.fill} shrink-0 mt-2`} />
                        <span>{exp}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-400 italic">No specific malicious signals detected. Structure appears regular.</p>
                )}
              </div>

              {/* Confidence factor */}
              <div className="border-t border-slate-800/80 pt-3 flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium">Analysis confidence factor:</span>
                <span className="text-slate-300 font-bold bg-slate-900 px-2 py-1 rounded border border-slate-800">
                  Confidence: {Math.round(result.confidence * 100)}%
                </span>
              </div>

            </div>
          )}

        </div>

        {/* Recent Scans Box */}
        <div id="recent-scans-card" className="bg-slate-900 border border-slate-800 rounded-xl p-5 md:p-6 shadow-xl">
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-800/60">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <History className="w-4 h-4 text-sky-400" />
              Recent Scan Logs
            </h3>
            {history.length > 0 && (
              <button
                id="btn-clear-history"
                type="button"
                onClick={clearHistory}
                className="text-xs text-red-400 hover:text-red-300 flex items-center gap-1 bg-slate-950/60 border border-slate-800 hover:border-red-500/20 px-2 py-1.5 rounded transition font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Logs
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="text-center py-6 text-slate-500 text-sm">
              <Shield className="w-8 h-8 text-slate-800 mx-auto mb-2" />
              No scans performed yet. Paste a link above to begin monitoring.
            </div>
          ) : (
            <div className="divide-y divide-slate-850 space-y-2">
              {history.map((item) => {
                const badgeStyle = getRiskColor(item.result.risk_level);
                return (
                  <div
                    id={`recent-item-${item.id}`}
                    key={item.id}
                    onClick={() => selectHistoryItem(item)}
                    className="flex items-center justify-between gap-4 p-3 rounded-lg bg-slate-950/40 hover:bg-slate-950/80 border border-transparent hover:border-slate-800 cursor-pointer transition-all group pt-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${badgeStyle.bg} ${badgeStyle.border}`}>
                          {item.result.risk_level}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="text-[10px] bg-slate-900 text-slate-400 px-1 py-0.2 rounded font-mono uppercase">
                          {item.mode}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-slate-300 truncate font-mono">
                        {item.content}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <span className="text-xs text-slate-400 font-semibold block">Risk</span>
                        <span className={`text-sm font-black ${badgeStyle.text}`}>
                          {Math.round(item.result.risk_score * 100)}%
                        </span>
                      </div>
                      
                      <button
                        type="button"
                        onClick={(e) => deleteHistoryItem(item.id, e)}
                        className="p-1 text-slate-600 hover:text-red-400 hover:bg-slate-900 rounded opacity-0 group-hover:opacity-100 transition focus:opacity-100"
                        title="Delete entry"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full max-w-3xl mx-auto px-4 py-6 text-center border-t border-slate-900 text-xs text-slate-600">
        <p>© 2026 PhishGuard. AI-Powered Malicious Risk Identification System. All analysis is heuristic and informational.</p>
      </footer>
    </div>
  );
}
