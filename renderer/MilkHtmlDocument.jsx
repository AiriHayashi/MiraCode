import React, { useMemo } from 'react';
import utilities from './milk-tailwind.css?inline';

const policy = [
  "default-src 'none'", "style-src 'unsafe-inline'", "img-src data:", "media-src data:",
  "font-src data:", "form-action 'none'", "base-uri 'none'", "frame-src 'none'", "object-src 'none'",
].join('; ');
const inertElements = new Set(['script','base','meta','link','noscript','animate','animatemotion','animatetransform','set','discard']);
const embeddedData = /^data:(?:image\/(?:png|jpeg|gif|webp|avif)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+);base64,/i;
const urlAttributes = new Set([
  'action','formaction','href','src','srcset','srcdoc','poster','data','background','cite',
  'ping','usemap','longdesc','manifest','archive','codebase','classid','profile','icon','lowsrc','dynsrc',
]);

export function prepareMilkHtml(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  function normalize(root) {
    for (const element of root.querySelectorAll('*')) {
      const tag = element.localName.toLowerCase();
      if (inertElements.has(tag)) { element.remove(); continue; }
      if (tag === 'template' && element.content) normalize(element.content);
      for (const attribute of [...element.attributes]) {
        const key = attribute.localName.toLowerCase();
        const value = attribute.value.trim();
        if (key.startsWith('on') || ['attributionsrc','download','target'].includes(key)) {
          element.removeAttributeNode(attribute);
          continue;
        }
        if (!urlAttributes.has(key)) continue;
        // Local SVG symbol references and image maps stay within the document.
        if ((key === 'href' && element.namespaceURI === 'http://www.w3.org/2000/svg' &&
            ['use','textpath'].includes(tag) || key === 'usemap') && /^#[\w.-]+$/.test(value)) continue;
        if ((key === 'src' && ['img','audio','video','source','track'].includes(tag) ||
            key === 'poster' && tag === 'video') && embeddedData.test(value)) continue;
        element.removeAttributeNode(attribute);
      }
    }
  }
  normalize(template.content);
  return template.innerHTML;
}

export default function MilkHtmlDocument({ html, title, style }) {
  const srcDoc = useMemo(() => `<!doctype html><html><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="${policy}">
    <style>html{color-scheme:light dark;font:14px system-ui}body{margin:12px}img,video{max-width:100%}
    ${utilities}</style></head><body>${prepareMilkHtml(html)}</body></html>`, [html]);
  return <iframe title={title || 'Milk HTML'} sandbox="" referrerPolicy="no-referrer"
    className="block w-full rounded-md border border-neutral-200" style={{height:280,...style}} srcDoc={srcDoc} />;
}
