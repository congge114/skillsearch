/**
 * Safe DOM-node Markdown renderer.
 * Converts untrusted GitHub SKILL.md / Markdown text into sanitized DOM nodes.
 * Supports nested lists, task checkboxes, fenced code blocks with language badge & copy button,
 * responsive keyboard-scrollable tables, blockquotes, and safe link resolution.
 */
(() => {
  'use strict';

  function internalPath(href, context) {
    if (!href || /^(?:#|\/\/|[a-z][a-z0-9+.-]*:)/i.test(href)) return null;
    let path;
    try { path = decodeURIComponent(href.split(/[?#]/)[0]); } catch { return null; }
    if (!path || /[\\\x00-\x1f]/.test(path) || path.startsWith('//')) return null;
    const parts = path.startsWith('/') ? [] : (context?.currentPath || '').split('/').slice(0, -1);
    for (const part of path.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (!parts.length) return null;
        parts.pop();
      } else parts.push(part);
    }
    return parts.join('/') || null;
  }

  function resolveSafeHref(rawHref, repoContext) {
    const href = String(rawHref ?? '').trim().replace(/^<|>$/g, '');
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
      const clean = internalPath(href, repoContext);
      if (!clean || repoContext.local) return null;
      const ref = encodeURIComponent(repoContext.ref || 'main');
      const encoded = clean.split('/').map(encodeURIComponent).join('/');
      return `https://github.com/${encodeURIComponent(repoContext.owner)}/${encodeURIComponent(repoContext.repo)}/blob/${ref}/${encoded}`;
    }
    return null;
  }

  function appendInline(parent, text, repoContext) {
    const tokenRe = /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|!\[([^\]]*)\]\(([^)\s]+(?:\([^)\s]*\)[^)\s]*)*)\)|\[([^\]]+)\]\(([^)\s]+(?:\([^)\s]*\)[^)\s]*)*)\))/g;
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
      } else if (token.startsWith('![')) {
        const alt = match[2] || '图片';
        const safeHref = resolveSafeHref(match[3], repoContext);
        if (safeHref) {
          const a = document.createElement('a');
          a.href = safeHref;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.className = 'md-img-link';
          a.textContent = `[图片: ${alt}]`;
          parent.appendChild(a);
        } else {
          parent.appendChild(document.createTextNode(`[图片: ${alt}]`));
        }
      } else if (token.startsWith('[')) {
        const label = match[4];
        const path = internalPath(match[5], repoContext);
        const safeHref = resolveSafeHref(match[5], repoContext);
        if (path && typeof repoContext?.onInternalLink === 'function') {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'md-internal-link';
          button.dataset.internalPath = path;
          button.textContent = label;
          button.addEventListener('click', () => repoContext.onInternalLink(path));
          parent.appendChild(button);
        } else if (safeHref) {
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

  function parseListLine(line) {
    const ulMatch = /^([ \t]*)[-*+]\s+(.*)$/.exec(line);
    if (ulMatch) {
      return {
        indent: ulMatch[1].replace(/\t/g, '  ').length,
        tag: 'ul',
        content: ulMatch[2],
      };
    }
    const olMatch = /^([ \t]*)\d+\.\s+(.*)$/.exec(line);
    if (olMatch) {
      return {
        indent: olMatch[1].replace(/\t/g, '  ').length,
        tag: 'ol',
        content: olMatch[2],
      };
    }
    return null;
  }

  function appendListItemContent(li, content, repoContext) {
    const taskMatch = /^\[([ xX])\]\s+(.*)$/.exec(content);
    if (taskMatch) {
      li.className = 'md-task-item';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.disabled = true;
      box.checked = taskMatch[1].toLowerCase() === 'x';
      box.setAttribute('aria-label', box.checked ? '已完成' : '未完成');
      const span = document.createElement('span');
      span.className = 'md-task-text';
      appendInline(span, taskMatch[2], repoContext);
      li.append(box, span);
      return;
    }
    appendInline(li, content, repoContext);
  }

  function buildCodeBlock(codeText, lang) {
    const wrap = document.createElement('div');
    wrap.className = 'md-code-block';

    const head = document.createElement('div');
    head.className = 'md-code-head';

    const label = document.createElement('span');
    label.className = 'md-code-lang';
    label.textContent = lang || 'code';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'md-code-copy';
    copyBtn.textContent = '复制';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(codeText);
        copyBtn.textContent = '已复制';
        setTimeout(() => { copyBtn.textContent = '复制'; }, 1500);
      } catch {
        copyBtn.textContent = '复制失败';
        setTimeout(() => { copyBtn.textContent = '复制'; }, 1500);
      }
    });

    head.append(label, copyBtn);

    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = codeText;
    pre.setAttribute('tabindex', '0');
    pre.setAttribute('role', 'region');
    pre.setAttribute('aria-label', lang ? lang + ' 代码块' : '代码块');
    pre.appendChild(code);

    wrap.append(head, pre);
    return wrap;
  }

  function renderMarkdownToFragment(markdown, repoContext = null) {
    let headingIndex = 0;
    const frag = document.createDocumentFragment();
    const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      if (!line.trim()) {
        i++;
        continue;
      }

      const fence = /^(`{3,}|~{3,})([\w.+-]*)/.exec(line.trim());
      if (fence) {
        const marker = fence[1];
        const lang = fence[2] || '';
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(marker)) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        frag.appendChild(buildCodeBlock(codeLines.join('\n'), lang));
        continue;
      }

      if (/^(?:[-*_]\s*){3,}$/.test(line.trim())) {
        frag.appendChild(document.createElement('hr'));
        i++;
        continue;
      }

      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        const level = Math.min(4, heading[1].length);
        const el = document.createElement(`h${level}`);
        appendInline(el, heading[2].trim(), repoContext);
        el.id = 'md-h-' + headingIndex++;
        if (el.textContent.trim() && Array.isArray(repoContext?.toc)) repoContext.toc.push({ id: el.id, level, text: el.textContent });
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
        const wrapper = document.createElement('div');
        wrapper.className = 'table-wrapper';
        wrapper.tabIndex = 0;
        wrapper.setAttribute('role', 'region');
        wrapper.setAttribute('aria-label', 'Markdown 表格');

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
        wrapper.appendChild(table);
        frag.appendChild(wrapper);
        continue;
      }

      const firstList = parseListLine(line);
      if (firstList) {
        const rootList = document.createElement(firstList.tag);
        const stack = [{ indent: firstList.indent, tag: firstList.tag, el: rootList, lastLi: null }];

        while (i < lines.length) {
          const parsed = parseListLine(lines[i]);
          if (!parsed) break;

          while (stack.length > 1 && parsed.indent < stack[stack.length - 1].indent) {
            stack.pop();
          }

          let top = stack[stack.length - 1];
          if (parsed.indent > top.indent && top.lastLi) {
            const nested = document.createElement(parsed.tag);
            top.lastLi.appendChild(nested);
            top = { indent: parsed.indent, tag: parsed.tag, el: nested, lastLi: null };
            stack.push(top);
          } else if (parsed.tag !== top.tag && stack.length === 1) {
            break;
          }

          const li = document.createElement('li');
          appendListItemContent(li, parsed.content, repoContext);
          top.el.appendChild(li);
          top.lastLi = li;
          i++;
        }
        frag.appendChild(rootList);
        continue;
      }

      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,6}\s|```|~~~|>\s?|\s*[-*+]\s+|\s*\d+\.\s+|(?:[-*_]\s*){3,}$)/.test(lines[i])
      ) {
        if (
          lines[i].includes('|') &&
          i + 1 < lines.length &&
          /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
        ) {
          break;
        }
        paraLines.push(lines[i].trim());
        i++;
      }
      if (!paraLines.length) paraLines.push(lines[i++].trim());
      const p = document.createElement('p');
      appendInline(p, paraLines.join(' '), repoContext);
      frag.appendChild(p);
    }

    return frag;
  }

  window.SkillSearchMarkdown = { renderMarkdownToFragment };
})();
