/**
 * Keys that can be recognised by their shape, because the company that issues them starts them all the same way.
 * Every length has an upper limit, so that no text, however odd, makes the search slow.
 */

export interface SecretFormat {
  issuer: string;
  shape: RegExp;
}

export const SECRET_FORMATS: SecretFormat[] = [
  // Clouds
  { issuer: "Amazon", shape: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/g },
  { issuer: "Google key", shape: /\bAIza[\w-]{35}/g },
  { issuer: "Google sign-in", shape: /\b(?:GOCSPX-[\w-]{20,60}|ya29\.[\w-]{20,400}|1\/\/0[\w-]{30,200})/g },
  { issuer: "Azure access link", shape: /\bsig=[A-Za-z0-9%+/]{30,120}(?:%3D|=){1,2}/g },
  { issuer: "DigitalOcean", shape: /\bdo[opr]_v1_[a-f0-9]{64}\b/g },
  { issuer: "Alibaba", shape: /\bLTAI[A-Za-z0-9]{12,30}\b/g },
  { issuer: "Databricks", shape: /\bdapi[a-f0-9]{32}\b/g },
  { issuer: "HashiCorp Vault", shape: /\bhv[sbr]\.[\w-]{20,300}/g },
  { issuer: "Fly", shape: /\bfo1_[\w-]{40,60}/g },
  { issuer: "PlanetScale", shape: /\bpscale_(?:tkn|pw|oauth)_[\w.-]{30,70}/g },
  { issuer: "Supabase", shape: /\b(?:sbp_[a-f0-9]{40}|sb_secret_[\w-]{20,60})/g },
  { issuer: "Doppler", shape: /\bdp\.(?:pt|st|ct|sa)\.[\w.-]{30,80}/g },

  // Code and developer tools
  { issuer: "GitHub", shape: /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_\w{40,255})\b/g },
  { issuer: "GitLab", shape: /\bgl(?:pat|dt|rt|cbt|ptt|soat)-[\w-]{20,60}/g },
  { issuer: "npm", shape: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { issuer: "PyPI", shape: /\bpypi-[\w-]{50,400}/g },
  { issuer: "Atlassian", shape: /\bATATT3[\w=-]{50,300}/g },
  { issuer: "Linear", shape: /\blin_(?:api|oauth)_[A-Za-z0-9]{30,70}/g },
  { issuer: "Notion", shape: /\bntn_[A-Za-z0-9]{40,60}/g },
  { issuer: "Sentry", shape: /\bsntry[su]_[\w+/=-]{40,300}/g },
  { issuer: "Grafana", shape: /\bgl(?:sa|c)_[\w+/=-]{30,300}/g },
  { issuer: "New Relic", shape: /\bNR(?:AK|JS|II)-[A-Za-z0-9]{19,40}/g },
  { issuer: "Postman", shape: /\bPMAK-[a-f0-9]{24}-[a-f0-9]{34}\b/g },
  { issuer: "Figma", shape: /\bfigd_[\w-]{30,60}/g },
  { issuer: "Airtable", shape: /\bpat[A-Za-z0-9]{14}\.[a-f0-9]{64}\b/g },

  // Artificial intelligence
  { issuer: "OpenAI and Anthropic", shape: /\bsk-[\w-]{20,250}/g },
  { issuer: "Hugging Face", shape: /\bhf_[A-Za-z0-9]{30,50}\b/g },
  { issuer: "Replicate", shape: /\br8_[A-Za-z0-9]{37}\b/g },

  // Payments and shops
  { issuer: "Stripe", shape: /\b(?:[rs]k_(?:live|test)|whsec)_[A-Za-z0-9+/=]{16,250}/g },
  { issuer: "Square", shape: /\bsq0(?:atp|csp|idp)-[\w-]{22,60}/g },
  { issuer: "Shopify", shape: /\bshp(?:at|ss|ca|pa)_[a-fA-F0-9]{32}\b/g },
  { issuer: "Razorpay", shape: /\brzp_(?:live|test)_[A-Za-z0-9]{14,30}/g },
  { issuer: "PayPal", shape: /\baccess_token\$production\$[a-z0-9]{16}\$[a-f0-9]{32}/g },

  // Messages
  { issuer: "Slack", shape: /\bx(?:ox[abeoprs]|app)-[A-Za-z0-9-]{10,250}/g },
  { issuer: "Slack address", shape: /hooks\.slack\.com\/(?:services|workflows)\/[\w/-]{20,200}/g },
  { issuer: "Discord address", shape: /discord(?:app)?\.com\/api\/webhooks\/\d{10,25}\/[\w-]{30,100}/g },
  { issuer: "Microsoft Teams address", shape: /\.webhook\.office\.com\/webhookb2\/[\w@/-]{40,300}/g },
  { issuer: "Telegram", shape: /\b\d{8,10}:AA[\w-]{33}/g },
  { issuer: "SendGrid", shape: /\bSG\.[\w-]{16,40}\.[\w-]{16,60}/g },
  { issuer: "Mailgun", shape: /\bkey-[a-f0-9]{32}\b/g },
  { issuer: "Mailchimp", shape: /\b[a-f0-9]{32}-us\d{1,2}\b/g },
  { issuer: "Twilio", shape: /\b(?:SK|AC)[a-f0-9]{32}\b/g },
  { issuer: "Facebook", shape: /\bEAA[A-Za-z0-9]{60,300}\b/g },
  { issuer: "Mapbox", shape: /\bsk\.eyJ[\w-]{20,200}\.[\w-]{10,60}/g },

  // Not tied to a company
  { issuer: "Signed sign-in token", shape: /\beyJ[\w-]{10,3000}\.eyJ[\w-]{10,6000}\.[\w-]{5,1000}/g },
  {
    issuer: "Sign-in header",
    shape: /\b(?:Bearer|Basic)\s{1,3}(?=[A-Za-z._~+/=-]{0,200}\d)[A-Za-z0-9._~+/=-]{16,3000}/g,
  },
  { issuer: "age key", shape: /\bAGE-SECRET-KEY-1[A-Z0-9]{58}\b/g },
];
