// Draws thumbnails with the SAME code the Studio page uses (js/thumbnail-draw.js), inside a real
// headless Chrome (Cloudflare Browser Run) on the site's /thumbnail-render.html page.
import puppeteer from "@cloudflare/puppeteer";

export async function renderMany(env, jobs) {
  const site = env.SITE || "https://www.conversationswithami.com";
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.goto(`${site}/thumbnail-render.html`, { waitUntil: "networkidle0", timeout: 45000 });
    const out = [];
    for (const job of jobs) {
      const dataUrl = await page.evaluate((j) => window.renderThumb(j), job);
      const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
      const bin = atob(b64); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      out.push(bytes);
    }
    return out;
  } finally {
    await browser.close();
  }
}
