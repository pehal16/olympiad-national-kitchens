import assert from "node:assert/strict";
import test from "node:test";
import {
  imageSearchLinks,
  nextImageRequest,
  searchAssistantImages,
  webImageRequest,
} from "../server/assistant-web-images.mjs";

test("image lookup uses one public topic and keeps image generation and other actions separate", () => {
  const request = webImageRequest("Найди 4 качественных фотографии слоёного теста в Яндекс Картинках и Google Картинках.");
  assert.deepEqual(request, { query: "слоёного теста", count: 4, shape: "", minLong: 800, commercial: false });
  assert.equal(webImageRequest("Найди фотографии Google Pixel.").query, "Google Pixel");
  assert.equal(webImageRequest("Найди картинки по истории фотографии.").query, "истории фотографии");
  assert.equal(webImageRequest("Найди фото Луны https://example.com/hidden user@example.com.").query, "Луны");
  assert.equal(webImageRequest("Нарисуй картинку с пирожками."), null);
  assert.equal(webImageRequest("Собери тест и найди к нему изображения."), null);
  assert.equal(webImageRequest("Не ищи картинки в интернете."), null);
  assert.equal(webImageRequest("Подбери горизонтальные фото облаков для коммерческого использования в высоком разрешении.").shape, "wide");
  assert.equal(webImageRequest("Найди фотографии.").query, "");
});

test("external image search links keep the topic and open the correct search mode", () => {
  const links = imageSearchLinks("Мясо & гарнир");
  assert.equal(links.length, 2);
  const yandex = new URL(links[0].url);
  const google = new URL(links[1].url);
  assert.equal(yandex.hostname, "yandex.ru");
  assert.equal(yandex.pathname, "/images/search");
  assert.equal(yandex.searchParams.get("text"), "Мясо & гарнир");
  assert.equal(google.hostname, "www.google.com");
  assert.equal(google.searchParams.get("udm"), "2");
  assert.equal(google.searchParams.get("q"), "Мясо & гарнир");
});

test("image lookup combines relevant catalogues, applies size and usage constraints and tolerates outages", async (t) => {
  const wikiPage = (title, width, host, code = "by-sa") => ({
    title: "File:" + title + ".jpg",
    imageinfo: [{
      mime: "image/jpeg", width, height: 900,
      descriptionurl: "https://commons.wikimedia.org/wiki/File:" + title + ".jpg",
      thumburl: "https://" + host + "/wikipedia/commons/thumb/a/aa/" + title + ".jpg/960px-" + title + ".jpg",
      extmetadata: {
        Artist: { value: '<a href="https://commons.wikimedia.org/wiki/User:Sample">Photography author</a>' },
        LicenseUrl: { value: "https://creativecommons.org/licenses/" + code + "/4.0/" },
      },
    }],
  });
  const called = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    called.push(url);
    if (url.hostname === "commons.wikimedia.org")
      return Response.json({ query: { pages: [
        wikiPage("Lunar rocks", 2200, "thumb.wikimedia.org"),
        wikiPage("Lunar rocks", 2200, "thumb.wikimedia.org"),
        wikiPage("Lunar rock small", 80, "thumb.wikimedia.org"),
        wikiPage("Lunar rock invalid", 2200, "img.example.net"),
        wikiPage("Lunar rock restricted", 2200, "thumb.wikimedia.org", "by-nc"),
      ] } });
    if (url.hostname === "wordpress.org") return Response.json([{
      title: { rendered: "Lunar rock in museum" },
      link: "https://wordpress.org/photos/photo/example/",
      _embedded: {
        author: [{ name: "Sample Author" }],
        "wp:featuredmedia": [{ media_details: {
          width: 2150, height: 1810, sizes: { medium: { source_url: "https://pd.w.org/2026/01/moon.jpg" } },
        } }],
      },
    }, {
      title: { rendered: "Apple pie" },
      link: "https://wordpress.org/photos/photo/apple/",
      _embedded: { "wp:featuredmedia": [{ media_details: {
        width: 2200, height: 1600, sizes: { medium: { source_url: "https://pd.w.org/2026/01/apple.jpg" } },
      } }] },
    }]);
    if (url.hostname === "images-api.nasa.gov") return new Response(null, { status: 503 });
    return Response.json({ data: [] });
  });
  const request = webImageRequest("Find 6 high-quality images of lunar rocks for commercial use.");
  const output = await searchAssistantImages({ ...request, query: "lunar rocks" }, "");
  assert.equal(new Set(called.map((url) => url.hostname)).size, 4);
  assert.equal(output.checked, 3);
  assert.deepEqual(output.unavailable, ["NASA Image and Video Library"]);
  assert.deepEqual(output.images.map(({ source }) => source), ["Wikimedia Commons", "WordPress Photo Directory"]);
  assert.equal(output.images[0].creator, "Photography author");
  assert.match(output.images[0].terms, /та же лицензи|ту же лицензи/u);
  assert.match(output.images[0].attribution, /CC BY-SA 4\.0/u);
  assert.ok(output.images[0].attribution.includes(output.images[0].page));
  assert.equal(output.images[1].license, "CC0 1.0");
});

test("photo searches recognize direct requests and a follow-up preserves the selected filters", () => {
  const request = webImageRequest("Покажи 12 фотографий слоёного теста с источниками");
  assert.equal(request.query, "слоёного теста");
  assert.equal(request.count,12);
  assert.equal(webImageRequest("Нужны фото Луны").query,"Луны");
  assert.equal(webImageRequest("Найди фотографии в моём файле"),null);
  const last = {imageRequest:request,imageSearchLinks:imageSearchLinks(request.query)};
  assert.deepEqual(nextImageRequest("Покажи ещё 4 фотографии",last),{...request,count:4,more:true});
  assert.equal(nextImageRequest("Ещё",{}),null);
  assert.equal(nextImageRequest("Найди ещё фотографии Луны",last),null);
});

test("HTTP 200 busy is retried and an incorrect alternate cut is not returned",async(t)=>{
  let attempts=0;
  const file=(name)=>({title:"File:"+name+".jpg",imageinfo:[{
    mime:"image/jpeg", width:2400,height:1800,descriptionurl:"https://commons.wikimedia.org/wiki/File:"+name+".jpg",
    thumburl:"https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/"+name+".jpg/640px-"+name+".jpg",
    extmetadata:{LicenseShortName:{value:"CC0"}},
  }]});
  t.mock.method(globalThis,"fetch",async(url)=>{
    if(url.hostname==="commons.wikimedia.org"){
      if(!attempts++) return Response.json({error:{code:"cirrussearch-too-busy-error"}});
      return Response.json({query:{pages:[file("Strip steak plate"),file("Ribeye steak"),file("New York Strip Steak")]}});
    }
    return Response.json({});
  });
  const request=webImageRequest("Найди 1 фото стейк стриплойн");
  const one=await searchAssistantImages(request,"strip steak|ribeye steak");
  assert.equal(attempts,2);
  assert.equal(one.images.length,1);
  const two=await searchAssistantImages({...request,more:true},"strip steak",[one.images[0].page,one.images[0].preview]);
  assert.equal(two.images.length,1);
  assert.notEqual(one.images[0].page,two.images[0].page);
  assert.ok([...one.images,...two.images].every(p=>/strip steak/iu.test(p.title)));
});

test("an exact Commons category can supply photographs with foreign-language captions", async (t) => {
  t.mock.method(globalThis,"fetch",async(url)=>{
    if(url.hostname!=="commons.wikimedia.org" || url.searchParams.get("generator")!=="categorymembers")
      return Response.json({});
    assert.equal(url.searchParams.get("gcmtitle"),"Category:puff pastry");
    return Response.json({query:{pages:[{title:"File:Pâte feuilletée.jpg",imageinfo:[{
      mime:"image/jpeg", width:2400,height:1800,descriptionurl:"https://commons.wikimedia.org/wiki/File:Pastry.jpg",
      thumburl:"https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/Pastry.jpg/640px-Pastry.jpg",
      extmetadata:{LicenseShortName:{value:"CC0"}},
    }]}]}});
  });
  const result=await searchAssistantImages(webImageRequest("Найди фотографии слоёного теста"),"puff pastry");
  assert.equal(result.images.length,1);
  assert.equal(result.images[0].title,"Pâte feuilletée");
  assert.equal(result.images[0].license,"CC0 1.0");
});
