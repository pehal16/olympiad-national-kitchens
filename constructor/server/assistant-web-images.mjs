import { load } from "cheerio";

const maxQuery = 160;
const defaultCount = 6;
const maxCount = 8;
const imageWord = /(?<!\p{L})(?:картин\p{L}*|изображени\p{L}*|фото(?:граф\p{L}*)?|иллюстраци\p{L}*|сним(?:ок|к\p{L}*)|images?|pictures?|photos?|photographs?|illustrations?)(?!\p{L})/iu;
const searchVerb = /^(?:(?:пожалуйста|давай(?:те)?|можешь(?:\s+ли)?|можно|а|теперь|please)[,\s]+)*(?:на[йи]ди(?:те)?|поищи(?:те)?|ищи(?:те)?|подбери(?:те)?|отыщи(?:те)?|(?:find|search for|look for))(?!\p{L})/iu;
const publicSearch = /(?<!\p{L})(?:из интернета|в интернете|в сети|из сети|со ссылками|с источниками|из открытых источников|online|on the web)(?!\p{L})/iu;
const namedSearches = /(?<!\p{L})(?:(?:(?:в|на|из|через)\s+)?(?:яндекс|yandex|гугл|google)[\s.-]+(?:картинк\p{L}*|images)|(?:в|на|из|через)\s+(?:яндекс(?:е)?|гугл(?:е)?|yandex|google)|и\s+(?:яндексе|гугле))(?!\p{L})/giu;
const stillOnly = /^(?:image\/(?:jpeg|png|webp|gif|svg\+xml))$/u;
const cc0 = "https://creativecommons.org/publicdomain/zero/1.0/";
const nasaTerms = "https://www.nasa.gov/nasa-brand-center/images-and-media/";
const previews = new Map([
  ["upload.wikimedia.org", /^\/wikipedia\/commons\//u],
  ["thumb.wikimedia.org", /^\/wikipedia\/commons\/thumb\//u],
  ["pd.w.org", /^\/\d{4}\/\d{2}\//u],
  ["images-assets.nasa.gov", /^\/image\/[\w-]+\/[\w-]+~(?:thumb|small|medium)\.(?:png|jpe?g|webp)$/iu],
  ["openaccess-cdn.clevelandart.org", /^\/[\w.-]+\/[\w.-]+_web\.jpe?g$/iu],
]);

const text = (value, limit = 180) => typeof value === "string"
  ? value.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/gu, " ").trim().slice(0, limit)
  : "";
const htmlText = (value, limit = 180) => typeof value === "string"
  ? text(load(value.slice(0, 5000), {}, false).text(), limit) : "";

export function webImageRequest(message) {
  const request = text(message, 600);
  if (!imageWord.test(request)) return null;
  const command = request.match(searchVerb)?.[0] ||
    (publicSearch.test(request) && request.match(/^(?:покажи(?:те)?|мне нужны|хочу найти|show me)(?!\p{L})/iu)?.[0]);
  if (!command) return null;
  const number = request.match(/(?<!\d)([1-9]\d?)\s+(?:(?:разн\p{L}*|качествен\p{L}*|четк\p{L}*|чётк\p{L}*|реальн\p{L}*|хорош\p{L}*|different|good)\s+)?(?=картин|изображен|фото|иллюстрац|сним|photos?|images?|pictures?)/iu)?.[1];
  const remaining = request.slice(command.length).replace(/https?:\/\/\S+|\S+@\S+/giu, " ");
  const subject = remaining
    .split(/(?:[.!?]|\s+и\s+(?:подпиши|укажи|напиши|приведи|добавь)(?!\p{L}))/iu)[0]
    .replace(publicSearch, " ")
    .replace(namedSearches, " ")
    .replace(/[\s,]+\b(?:and)\s*$/iu, "")
    .replace(/[\s,]+и\s*$/iu, "")
    .replace(/(?<!\p{L})(?:с указанием источника|с лицензией|можно использовать|для урока|для презентации|для доклада|для (?:не)?коммерческ\p{L}* использован\p{L}*|for a lesson|for my presentation|for (?:non-)?commercial use|в хорошем качестве|в высоком разрешении|high resolution)(?!\p{L})/giu, " ")
    .replace(imageWord, " ")
    .replace(/(?<!\p{L})(?:мне|качествен\p{L}*|реальн\p{L}*|хорош\p{L}*|действительн\p{L}*|горизонтальн\p{L}*|вертикальн\p{L}*)(?!\p{L})/giu, " ")
    .replace(number ? /^\s*[1-9]\d?\s+/u : /^\s+/u, "")
    .replace(/^[\s,:"«']*(?:(?:и|and)\s+)?(?:(?:по тем[еуы]|про|об|о|на тему|of|about|for|по|с)\s+)?/iu, "")
    .replace(/^[\s,:"«']+|[\s,:"»']+$/gu, "");
  const query = text(subject.replace(/[^\p{L}\p{N}\s,.'’()\-–]/gu, " "), maxQuery);
  return {
    query: /\p{L}{2}/u.test(query) ? query : "",
    count: number ? Math.min(+number, maxCount) : defaultCount,
    shape: /горизонтальн|альбомн|landscape format/iu.test(request) ? "wide" : /вертикальн|портретн.{0,8}формат|portrait format/iu.test(request) ? "tall" : "",
    minLong: /высок\p{L}*\s+разрешен|high[- ]resolution|больш\p{L}*\s+разрешен/iu.test(request) ? 1600 : 800,
    commercial: /коммерческ|commercial use/iu.test(request) && !/некоммерческ|non[- ]commercial/iu.test(request),
  };
}

export function imageSearchLinks(query) {
  if (!query) return [];
  const yandex = new URL("https://yandex.ru/images/search");
  yandex.searchParams.set("text", query);
  const google = new URL("https://www.google.com/search");
  google.searchParams.set("q", query);
  google.searchParams.set("udm", "2");
  return [
    { title: "Яндекс Картинки", url: yandex.href },
    { title: "Google Картинки", url: google.href },
  ];
}

function httpsUrl(value, hostPattern) {
  try {
    if (typeof value !== "string" || value.length > 700) return "";
    const url = new URL(value.startsWith("//") ? "https:" + value : value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      hostPattern.test(url.hostname) ? url.href : "";
  } catch {
    return "";
  }
}

function previewUrl(value) {
  const href = httpsUrl(value, /^(?:upload\.wikimedia\.org|thumb\.wikimedia\.org|pd\.w\.org|images-assets\.nasa\.gov|openaccess-cdn\.clevelandart\.org)$/u);
  if (!href) return "";
  const url = new URL(href);
  if (!previews.get(url.hostname)?.test(url.pathname)) return "";
  url.search = "";
  url.hash = "";
  return url.href;
}

function sharedLicense(label, licenseUrl) {
  const url = httpsUrl(licenseUrl, /^(?:www\.)?creativecommons\.org$/u);
  const known = url && new URL(url).pathname.match(/^\/licenses\/(by(?:-nc)?(?:-sa|-nd)?)\/(1\.0|2\.0|2\.5|3\.0|4\.0)(?:\/|$)/u);
  if (known) {
    const [, code, version] = known;
    const terms = ["Укажите автора и источник"];
    if (code.includes("-nc")) terms.push("Только некоммерческое использование");
    if (code.includes("-nd")) terms.push("Распространение без изменений");
    if (code.includes("-sa")) terms.push("При публикации переработки используйте ту же лицензию");
    return { license: "CC " + code.toUpperCase() + " " + version, licenseUrl: url, terms: terms.join(". ") + ".", reusable: !code.includes("-nc") };
  }
  if (/^cc0(?:\s+1\.0)?$/iu.test(label) || /\/publicdomain\/zero\/1\.0\//u.test(url)) {
    return { license: "CC0 1.0", licenseUrl: cc0, terms: "Свободное использование по условиям CC0.", reusable: true };
  }
  if (/^(?:public domain|общественное достояние|pd)$/iu.test(label) || /\/publicdomain\/mark\/1\.0\//u.test(url)) {
    return {
      license: "Общественное достояние", licenseUrl: url,
      terms: "Статус указан на странице источника.", reusable: true,
    };
  }
  return null;
}

function size(width, height) {
  const w = Number(width), h = Number(height);
  return Number.isInteger(w) && w > 0 && w <= 150_000 &&
    Number.isInteger(h) && h > 0 && h <= 150_000 ? { width: w, height: h } : {};
}

function image({ title, creator, source, page, preview, words, dimensions, rights }) {
  if (!title || !page || !preview || !rights) return null;
  const { license, licenseUrl, terms, reusable } = rights;
  const attribution = [
    "«" + title + "»",
    creator ? "Автор — " + creator : "Автор не указан",
    "Источник — " + source,
    license + (licenseUrl ? " (" + licenseUrl + ")" : ""),
    page,
  ].join("\n");
  return { title, creator, source, page, preview, ...dimensions, license, licenseUrl, terms, attribution, reusable, words };
}

async function json(endpoint, params) {
  const url = new URL(endpoint);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    headers: {
      "Accept": "application/json",
      "User-Agent": "GKTSCollegeImageLookup/1.0 (https://github.com/pehal16/olympiad-national-kitchens)",
    },
    redirect: "error",
    signal: AbortSignal.timeout(7200),
  });
  const maxBytes = 800_000;
  if (!response.ok || Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw new Error("Image source unavailable");
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body || []) {
    length += chunk.length;
    if (length > maxBytes) throw new Error("Image source response exceeds limit");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function commons(query) {
  const response = await json("https://commons.wikimedia.org/w/api.php", {
    action: "query", generator: "search", gsrnamespace: "6", gsrlimit: "12",
    gsrsearch: query, prop: "imageinfo", iiprop: "url|size|mime|extmetadata",
    iiurlwidth: "640", iiextmetadatafilter: "Artist|ObjectName|LicenseShortName|LicenseUrl|ImageDescription|UsageTerms",
    format: "json", formatversion: "2",
  });
  return (response.query?.pages || []).slice(0, 12).map((page) => {
    const info = page.imageinfo?.[0];
    if (!info || !stillOnly.test(info.mime || "")) return null;
    const meta = info.extmetadata || {};
    const title = htmlText(meta.ObjectName?.value) || text(page.title?.replace(/^File:|\.[a-z0-9]+$/giu, ""));
    return image({
      title, creator: htmlText(meta.Artist?.value, 150), source: "Wikimedia Commons",
      page: httpsUrl(info.descriptionurl, /^commons\.wikimedia\.org$/u), preview: previewUrl(info.thumburl),
      words: title + " " + htmlText(meta.ImageDescription?.value, 900),
      dimensions: size(info.width, info.height),
      rights: sharedLicense(htmlText(meta.LicenseShortName?.value), meta.LicenseUrl?.value),
    });
  });
}

async function wordpress(query) {
  const response = await json("https://wordpress.org/photos/wp-json/wp/v2/photos", {
    search: query, per_page: "12", _embed: "author,wp:featuredmedia,wp:term",
    _fields: "title,link,photo-thumbnail-url,_links,_embedded,excerpt",
  });
  return (Array.isArray(response) ? response : []).slice(0, 12).map((entry) => {
    const media = entry._embedded?.["wp:featuredmedia"]?.[0];
    const title = htmlText(media?.alt_text) || htmlText(entry.title?.rendered);
    const sizes = media?.media_details?.sizes || {};
    const tags = (entry._embedded?.["wp:term"] || []).flat().slice(0, 30)
      .map((tag) => htmlText(tag?.name, 70)).join(" ");
    return image({
      title, creator: htmlText(entry._embedded?.author?.[0]?.name, 150),
      source: "WordPress Photo Directory", page: httpsUrl(entry.link, /^wordpress\.org$/u),
      preview: previewUrl(sizes.medium_large?.source_url || sizes.medium?.source_url || entry["photo-thumbnail-url"]),
      words: [title, tags, htmlText(entry.excerpt?.rendered, 900)].join(" "),
      dimensions: size(media?.media_details?.width, media?.media_details?.height),
      rights: sharedLicense("CC0", cc0),
    });
  });
}

async function nasa(query) {
  const { collection } = await json("https://images-api.nasa.gov/search", {
    q: query, media_type: "image", page_size: "12",
  });
  return (collection?.items || []).slice(0, 12).map((entry) => {
    const data = entry.data?.[0];
    if (!/^[\w-]{2,100}$/u.test(data?.nasa_id || "") || data.media_type !== "image") return null;
    const preview = (entry.links || []).map(({ href }) => previewUrl(href)).find(Boolean);
    return image({
      title: text(data.title), creator: text(data.photographer || data.secondary_creator, 150),
      source: "NASA Image and Video Library", page: "https://images.nasa.gov/details/" + data.nasa_id, preview,
      words: [text(data.title), text(data.description, 750), ...(Array.isArray(data.keywords) ? data.keywords.slice(0, 12).map((item) => text(item, 90)) : [])].join(" "),
      rights: {
        license: "Правила использования NASA", licenseUrl: nasaTerms,
        terms: "Проверьте подпись и отметки о правах на странице изображения.", reusable: false,
      },
    });
  });
}

async function cleveland(query) {
  const response = await json("https://openaccess-api.clevelandart.org/api/artworks/", {
    q: query, has_image: "1", cc0: "1", limit: "12",
  });
  return (response.data || []).slice(0, 12).map((entry) => {
    if (entry.share_license_status !== "CC0") return null;
    const creator = text((entry.creators || []).slice(0, 3).map(({ description }) => description).filter(Boolean).join(", "), 150);
    const full = entry.images?.print || entry.images?.web;
    return image({
      title: text(entry.title), creator, source: "Cleveland Museum of Art",
      page: httpsUrl(entry.url, /^(?:www\.)?clevelandart\.org$/u), preview: previewUrl(entry.images?.web?.url),
      dimensions: size(full?.width, full?.height),
      words: [text(entry.title), creator, text(entry.description, 900), text(entry.type)].join(" "),
      rights: sharedLicense("CC0", cc0),
    });
  });
}

const stop = new Set("там тем тему где для урок занятие фото фотографий фотографии pictures photo images image показать найти это the a an of from for and with good best classic".split(" "));
function keywords(value) {
  return new Set((value.toLowerCase().replace(/ё/gu, "е").match(/[\p{L}\p{N}]{2,}/gu) || [])
    .filter((word) => !stop.has(word))
    .map((word) => /^[a-z]{4,}$/u.test(word)
      ? word.replace(/([^s])s$/u, "$1")
      : word.length > 4 ? word.replace(/(?:ыми|ими|ого|ему|ам|ях|ов|ый|ий|ая|ою|ую|[аяуеоыи])$/u, "") : word));
}

export async function searchAssistantImages(request, translated) {
  const { query, count, shape, minLong, commercial } = request;
  if (!query) return { images: [], unavailable: [], checked: 0 };
  const english = typeof translated === "string" && translated.length <= maxQuery &&
    /^[\p{Script=Latin}\p{N}][\p{Script=Latin}\p{N}\s,'’().-]*$/u.test(translated)
    ? text(translated, maxQuery) : "";
  const lookup = english || query;
  const providers = [
    ["Wikimedia Commons", Promise.allSettled([commons(lookup), ...(english && english.toLowerCase() !== query.toLowerCase() ? [commons(query)] : [])]).then((attempts) => {
      if (attempts.every(({ status }) => status === "rejected")) throw new Error("Commons unavailable");
      return attempts.flatMap(({ status, value }) => status === "fulfilled" ? value : []);
    })],
    ["WordPress Photo Directory", wordpress(lookup)],
    ["NASA Image and Video Library", nasa(lookup)],
    ["Cleveland Museum of Art", cleveland(lookup)],
  ];
  const responses = await Promise.allSettled(providers.map(([, result]) => result));
  const terms = [keywords(query), keywords(lookup)].filter((words) => words.size);
  const seen = new Set();
  const candidates = responses.flatMap(({ status, value }) => status === "fulfilled" ? value.filter(Boolean) : []).flatMap((record) => {
    const { width, height, words, preview, page, reusable } = record;
    if (seen.has(page) || seen.has(preview) || (commercial && !reusable)) return [];
    if ((width && (Math.max(width, height) < minLong || Math.min(width, height) < 280)) ||
        (!width && (shape || minLong > 800)) ||
        (shape === "wide" && width < height) || (shape === "tall" && height < width)) return [];
    const allWords = keywords(words);
    const titleWords = keywords(record.title + " " + record.creator);
    const score = Math.max(0, ...terms.map((set) => {
      const match = [...set].filter((word) => allWords.has(word));
      return match.length ? (match.length / set.size) * 7 +
        match.filter((word) => titleWords.has(word)).length * 2 : 0;
    }));
    if (score < 3) return [];
    seen.add(page);
    seen.add(preview);
    return [{ record, score: score + (width ? 1 : 0) + (reusable ? 0.5 : 0) }];
  });
  const selected = [];
  const perSource = new Map();
  while (selected.length < count && candidates.length) {
    const merit = ({ score, record }) => score - (perSource.get(record.source) || 0) * 2.5;
    candidates.sort((a, b) => merit(b) - merit(a));
    const { record: { words, reusable, ...result } } = candidates.shift();
    selected.push(result);
    perSource.set(result.source, (perSource.get(result.source) || 0) + 1);
  }
  return {
    images: selected,
    checked: responses.filter(({ status }) => status === "fulfilled").length,
    unavailable: responses.flatMap(({ status }, index) => status === "rejected" ? [providers[index][0]] : []),
  };
}
