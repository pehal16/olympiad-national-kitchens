import { load } from "cheerio";

// Only applied to the college's own flowing tables. The assessment blanks
// have absolute coordinates and use their separate PDF/Word layout engine.
function keepTogether($, paragraphs) {
  paragraphs.each((_, p) => {
    const paragraph = $(p);
    if (!paragraph.children("w\\:pPr").length) paragraph.prepend("<w:pPr/>");
    const props = paragraph.children("w\\:pPr");
    if (props.children("w\\:keepNext").length) return;
    const style = props.children("w\\:pStyle");
    if (style.length) style.after("<w:keepNext/>");
    else props.prepend("<w:keepNext/>");
  });
}

function compactGap($, p) {
  const paragraph = $(p);
  if (paragraph.find("w\\:t").text().trim() || paragraph.find("w\\:br").length)
    return;
  const spacing =
    '<w:spacing w:before="0" w:after="0" w:line="75" w:lineRule="exact"/>';
  const props = paragraph.children("w\\:pPr");
  if (!props.length) paragraph.prepend("<w:pPr>" + spacing + "</w:pPr>");
  else {
    props.children("w\\:spacing").remove();
    const mark = props.children("w\\:rPr");
    if (mark.length) mark.before(spacing);
    else props.append(spacing);
  }
}

export function printWordTables(
  xml,
  kind,
  { formOnly = false, compact = false } = {},
) {
  // The original XML already contains escaped field values. Keep ampersands,
  // literal placeholders and line breaks untouched during serialization.
  const $ = load(xml, { xml: { decodeEntities: false } });
  const body = $("w\\:body");
  const tables = body.children("w\\:tbl");
  const scholarship = kind === "scholarship";
  const section = body.children("w\\:sectPr");
  const margins = section.children("w\\:pgMar");
  const notes = tables
    .last()
    .nextAll("w\\:p")
    .filter((_, p) => $(p).find("w\\:pageBreakBefore").length > 0)
    .first();
  if (scholarship && formOnly && notes.length) {
    notes.nextAll("w\\:p").remove();
    notes.remove();
  }
  if (!scholarship || compact) {
    // Use the white space around the form before reducing any text.
    margins.attr({ "w:top": "426", "w:bottom": "426" });
    body.children("w\\:p").each((_, p) => {
      if (p === notes[0]) return false;
      compactGap($, p);
    });
  }
  if (kind === "grades") {
    // The source specifies a custom paper code. Use real A4 on all drivers.
    section
      .children("w\\:pgSz")
      .attr({ "w:w": "16838", "w:h": "11906", "w:code": "9" });
  }
  tables.each((index, table) => {
    const rows = $(table).children("w\\:tr");
    const records = rows.filter((_, r) => !$(r).find("w\\:tblHeader").length);
    rows.each((_, row) => {
      const tr = $(row);
      if (!tr.children("w\\:trPr").length) tr.prepend("<w:trPr/>");
      const props = tr.children("w\\:trPr");
      props.children("w\\:cantSplit").slice(1).remove();
      if (!props.children("w\\:cantSplit").length)
        props.prepend("<w:cantSplit/>");
    });
    // A minimum row height is useful for short reports. On longer reports
    // let Word size the rows to the complete subject and absence text.
    if (kind === "grades" && records.length >= 11)
      records
        .find("w\\:trHeight")
        .attr({ "w:val": "360", "w:hRule": "atLeast" });
    if (kind === "year" && records.length >= 13)
      records
        .find("w\\:trHeight")
        .attr({ "w:val": "280", "w:hRule": "atLeast" });
    const last = index === tables.length - 1;
    // Attach totals to the final records. The main annual table is followed
    // by a deliberate page break, not by the signature block.
    const tail = records.slice(scholarship ? -4 : kind === "grades" ? -2 : -3);
    keepTogether($, (last ? tail : tail.slice(0, -1)).find("w\\:p"));
  });
  const signatures = tables.last().nextAll("w\\:p");
  const boundary = signatures.toArray().indexOf(notes[0]);
  const chain = boundary < 0 ? signatures : signatures.slice(0, boundary);
  keepTogether($, chain.slice(0, -1));
  return $.xml();
}
