/**
 * Safe DOM-node Markdown renderer (zero innerHTML).
 * Converts untrusted GitHub SKILL.md / Markdown text into sanitized DOM nodes.
 */

function resolveSafeHref(rawHref, repoContext) {
  const href = String(rawHref ?? '').trim();
  if (!href || href.startsWith('#')) return null;
  if (/^https?:\/\//i.test(href)) {
    try {
      const parsed = new URL(href);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
    } catch {
      return null;
    }
    return null;
  }
  if (repoContext?.owner && repoContext?.repo && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)) {
    const clean = href.replace(/^\.?\//, '');
    const ref = encodeURIComponent(repoContext.ref || 'main');
    const encoded = clean.split('/').map(encodeURIComponent).join('/');
    return `https://github.com/${encodeURIComponent(repoContext.owner)}/${encodeURIComponent(repoContext.repo)}/blob/${ref}/${encoded}`;
  }
  return null;
}

function appendInline(parent, text, repoContext) {
  const tokenRe = /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|\[([^\]]+)\]\(([^)\s]+)\))/g;
  let lastIndex = 0;
  let match;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const token = match[0];
    if (token.startsWith('`')) {
      const code = document.createElement('code');
      code.textContent = token.slice(1, -1);
      parent.appendChild(code);
    } else if (token.startsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = token.slice(2, -2);
      parent.appendChild(strong);
    } else if (token.startsWith('~~')) {
      const del = document.createElement('del');
      del.textContent = token.slice(2, -2);
      parent.appendChild(del);
    } else if (token.startsWith('*')) {
      const em = document.createElement('em');
      em.textContent = token.slice(1, -1);
      parent.appendChild(em);
    } else if (token.startsWith('[')) {
      const label = match[2];
      const safeHref = resolveSafeHref(match[3], repoContext);
      if (safeHref) {
        const a = document.createElement('a');
        a.href = safeHref;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = label;
        parent.appendChild(a);
      } else {
        parent.appendChild(document.createTextNode(label));
      }
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    parent.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

function splitTableRow(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map(cell => cell.trim());
}

export function renderMarkdownToFragment(markdown, repoContext = null) {
  const frag = document.createDocumentFragment();
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = /^(`{3,}|~{3,})([\w-]*)/.exec(line.trim());
    if (fence) {
      const marker = fence[1];
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = codeLines.join('\n');
      pre.appendChild(code);
      frag.appendChild(pre);
      continue;
    }

    if (/^(?:[-*_]\s*){3,}$/.test(line.trim())) {
      frag.appendChild(document.createElement('hr'));
      i++;
      continue;
    }

    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const level = Math.min(4, heading[1].length);
      const el = document.createElement(`h${level}`);
      appendInline(el, heading[2].trim(), repoContext);
      frag.appendChild(el);
      i++;
      continue;
    }

    if (line.trim().startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      const bq = document.createElement('blockquote');
      const p = document.createElement('p');
      appendInline(p, quoteLines.join(' '), repoContext);
      bq.appendChild(p);
      frag.appendChild(bq);
      continue;
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const headerCells = splitTableRow(line);
      i += 2;
      const table = document.createElement('table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const cell of headerCells) {
        const th = document.createElement('th');
        appendInline(th, cell, repoContext);
        hr.appendChild(th);
      }
      thead.appendChild(hr);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        const tr = document.createElement('tr');
        for (const cell of splitTableRow(lines[i])) {
          const td = document.createElement('td');
          appendInline(td, cell, repoContext);
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
        i++;
      }
      table.appendChild(tbody);
      frag.appendChild(table);
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const ul = document.createElement('ul');
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const li = document.createElement('li');
        appendInline(li, lines[i].replace(/^\s*[-*+]\s+/, ''), repoContext);
        ul.appendChild(li);
        i++;
      }
      frag.appendChild(ul);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const ol = document.createElement('ol');
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const li = document.createElement('li');
        appendInline(li, lines[i].replace(/^\s*\d+\.\s+/, ''), repoContext);
        ol.appendChild(li);
        i++;
      }
      frag.appendChild(ol);
      continue;
    }

    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|```|~~~|>\s?|\s*[-*+]\s+|\s*\d+\.\s+|(?:[-*_]\s*){3,}$)/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    const p = document.createElement('p');
    appendInline(p, paraLines.join(' '), repoContext);
    frag.appendChild(p);
  }

  return frag;
}
