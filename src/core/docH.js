// Documento H (pedido 7): preenche o modelo oficial da PSP (Word com campos de formulário) com os dados do registo.
// O modelo fica em src/assets/documento-h.docx, tal como a PSP o distribui (só sem o nome do autor nos metadados).
const fs = require('node:fs'), path = require('node:path'), JSZip = require('jszip');
const TEMPLATE = path.join(__dirname, '../assets/documento-h.docx');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Campos do formulário pela ordem em que aparecem no documento (1 = primeiro), com o seu tipo
function fields(xml) {
  const out = [], re = /<w:fldChar w:fldCharType="(begin|separate|end)"[^>]*?(?:\/>|>([\s\S]*?)<\/w:fldChar>)/g;
  let depth = 0, cur = null, m;
  while ((m = re.exec(xml))) {
    if (m[1] === 'begin' && ++depth === 1) {
      const ff = m[2] || '';
      cur = { begin: m.index, ff: [m.index, m.index + m[0].length], kind: /<w:ddList/.test(ff) ? 'list' : /<w:checkBox/.test(ff) ? 'check' : /<w:textInput/.test(ff) ? 'text' : '' };
    } else if (m[1] === 'separate' && depth === 1 && cur) cur.sep = m.index;
    else if (m[1] === 'end' && --depth === 0 && cur) { cur.end = m.index; out.push(cur); cur = null; }
  }
  return out;
}
// values: { n.º do campo: texto | true (assinalar) | índice da lista }
function fillXml(xml, values) {
  const list = fields(xml);
  for (let i = list.length; i >= 1; i--) {
    const f = list[i - 1], v = values[i];
    if (v === undefined || v === null || v === '') continue;
    if (f.kind === 'text' && f.sep !== undefined) {
      const from = xml.indexOf('</w:r>', f.sep) + 6, to = Math.max(xml.lastIndexOf('<w:r>', f.end), xml.lastIndexOf('<w:r ', f.end));
      const mid = xml.slice(from, to), first = mid.match(/<w:r[ >][\s\S]*?<\/w:r>/), rPr = first?.[0].match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] || '';
      const run = `<w:r>${rPr}<w:t xml:space="preserve">${esc(v)}</w:t></w:r>`;
      const kept = mid.replace(/<w:r[ >][\s\S]*?<\/w:r>/g, ''), at = first ? first.index : 0;
      xml = xml.slice(0, from) + kept.slice(0, at) + run + kept.slice(at) + xml.slice(to);
    } else if (f.kind === 'check' && v === true) {
      const ff = xml.slice(...f.ff).replace(/<w:default w:val="0"\/>/, '<w:default w:val="1"/>').replace(/<w:checked[^>]*\/>/, '').replace('</w:checkBox>', '<w:checked/></w:checkBox>');
      xml = xml.slice(0, f.ff[0]) + ff + xml.slice(f.ff[1]);
    } else if (f.kind === 'list' && Number.isInteger(v)) {
      const ff = xml.slice(...f.ff).replace(/<w:result w:val="\d+"\/>/, '').replace('<w:ddList>', `<w:ddList><w:result w:val="${v}"/>`);
      xml = xml.slice(0, f.ff[0]) + ff + xml.slice(f.ff[1]);
    }
  }
  return xml;
}
// N.º dos campos no modelo (ver o teste «Documento H»)
const F = {
  seller: { name: 3, doc: 4, valid: [9, 10, 11], birth: [13, 14, 15], street: 22, phone: 32, mobile: 33, email: 34 },
  buyer: { name: 36, doc: 37, exempt: 54, street: 60, phone: 70, mobile: 71, email: 72 },
  class: { A: 73, B: 74, B1: 75, C: 76, D: 77, E: 78, F: 79, G: 80 },
  livrete: 81, calibre: 83, type: 84, make: 85, model: 86, serial: 87, date: [89, 90, 91],
};
// Valores a partir do registo: d = documento (com party = cópia do vendedor), m = linha da arma, shop = dados do alvará
function values(shop, d, m) {
  const v = {}, p = d.party || {}, w = m.item, date = ([a, b, c], s) => { if (!s) return; const [y, mo, da] = s.split('-'); v[a] = da; v[b] = Number(mo); v[c] = y; };
  const phone = (who, t) => { if (!t) return; v[/^(\+?351)?9/.test(String(t).replace(/[\s.-]/g, '')) ? F[who].mobile : F[who].phone] = t; };
  v[F.seller.name] = p.name; v[F.seller.doc] = [p.doc_no, p.doc_type && p.doc_type !== 'Cartão de Cidadão' ? `(${p.doc_type})` : ''].filter(Boolean).join(' ');
  date(F.seller.valid, p.doc_valid); date(F.seller.birth, p.birth); v[F.seller.street] = p.address; phone('seller', p.phone); v[F.seller.email] = p.email;
  v[F.buyer.name] = shop.name; v[F.buyer.doc] = shop.nif ? `NIF ${shop.nif}` : '';
  v[F.buyer.exempt] = shop.alvara ? `Alvará de armeiro n.º ${shop.alvara}${shop.alvara_type ? ` (tipo ${shop.alvara_type})` : ''}` : '';
  v[F.buyer.street] = shop.address; phone('buyer', shop.phone); v[F.buyer.email] = shop.email;
  if (F.class[w.class]) v[F.class[w.class]] = true;
  const ids = (() => { try { return JSON.parse(w.idnums || '[]'); } catch { return []; } })();
  Object.assign(v, { [F.livrete]: w.livrete, [F.calibre]: w.calibre, [F.type]: w.type, [F.make]: w.make, [F.model]: w.model,
    [F.serial]: [w.serial, ...ids.map(r => `${r.type ? r.type + ' ' : ''}${r.number}`)].filter(Boolean).join('; ') });
  date(F.date, d.date);
  return v;
}
async function documentH(shop, d, m, template = fs.readFileSync(TEMPLATE)) {
  const z = await JSZip.loadAsync(template), f = 'word/document.xml';
  z.file(f, fillXml(await z.file(f).async('string'), values(shop, d, m)));
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
module.exports = { documentH, fields, fillXml, values, F, TEMPLATE };
