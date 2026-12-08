export default async function handler(req, res) {
  const protocol = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers.host;
  const workerOrigin = `${protocol}://${host}/api/ritsatv`;

  const browserHeaders = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Referer": "https://ritsatv.ru",
    "Origin": "https://ritsatv.ru"
  };

  // 1. Proxy dla kawałków wideo (.ts) oraz pod-playlist (.m3u8)
  if (req.query.proxy) {
    const targetUrl = req.query.proxy;
    try {
      const proxyRes = await fetch(targetUrl, { headers: browserHeaders });
      const contentType = proxyRes.headers.get("content-type") || "";

      if (targetUrl.includes(".m3u8") || contentType.includes("mpegurl")) {
        let subPlaylist = await proxyRes.text();
        const baseTarget = targetUrl.substring(0, targetUrl.lastIndexOf("/") + 1);

        subPlaylist = subPlaylist.split("\n").map(line => {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith("#")) return line;
          const fullSegUrl = trimmed.startsWith("http") ? trimmed : baseTarget + trimmed;
          return `${workerOrigin}?proxy=${encodeURIComponent(fullSegUrl)}`;
        }).join("\n");

        res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Access-Control-Allow-Origin", "*");
        return res.status(200).send(subPlaylist);
      }

      const arrayBuffer = await proxyRes.arrayBuffer();
      res.setHeader("Content-Type", "video/MP2T");
      res.setHeader("Access-Control-Allow-Origin", "*");
      return res.status(proxyRes.status).send(Buffer.from(arrayBuffer));
    } catch (e) {
      return res.status(500).send("Błąd proxy: " + e.message);
    }
  }

  // 2. Generowanie tokena dokładnie według schematu ze strony Ritsa TV
  try {
    const ipHost = "ipv4" + ".icanhazip.com";
    const ipRes = await fetch("https://" + ipHost);
    const workerIp = (await ipRes.text()).trim();

    const now = Math.floor(Date.now() / 1000);
    const exp = now + 7200;

    // Dokładny schemat Base64 z oryginalnego skryptu
    const toBase64Url = (str) => Buffer.from(str).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

    const headerB64 = toBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const payloadB64 = toBase64Url(JSON.stringify({
      exp: exp,
      iat: now,
      ip: workerIp,
      stream: "live"
    }));

    const secret = "9r#T8$kLp@9qZ!eR5tWvY2x^7uD*1mN3c6F$4jH%sD";
    const dataToSign = `${headerB64}.${payloadB64}`;
    const sigB64 = toBase64Url(dataToSign + secret);
    const token = `${dataToSign}.${sigB64}`;

    const targetHost = "ritsatvprx" + ".ms2020vv.workers.dev";
    const freshPlaylistUrl = `https://${targetHost}/stream/${token}/live/playlist.m3u8`;

    const m3u8Res = await fetch(freshPlaylistUrl, { headers: browserHeaders });
    if (!m3u8Res.ok) {
      return res.status(m3u8Res.status).send(`Serwer odrzucił żądanie (kod ${m3u8Res.status}) dla IPv4: ${workerIp}`);
    }

    let m3u8Text = await m3u8Res.text();
    const basePlaylistUrl = freshPlaylistUrl.substring(0, freshPlaylistUrl.lastIndexOf("/") + 1);

    m3u8Text = m3u8Text.split("\n").map(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return line;
      const fullUrl = trimmed.startsWith("http") ? trimmed : basePlaylistUrl + trimmed;
      return `${workerOrigin}?proxy=${encodeURIComponent(fullUrl)}`;
    }).join("\n");

    res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(200).send(m3u8Text);

  } catch (err) {
    return res.status(500).send("Błąd generowania strumienia: " + err.message);
  }
}
