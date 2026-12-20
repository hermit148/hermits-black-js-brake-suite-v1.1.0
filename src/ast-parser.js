#!/usr/bin/env node
'use strict';

const parser = typeof module === 'undefined' ? self.acorn : require('acorn');

function parse(source, mode) {
  const options = { ecmaVersion: 'latest', locations: true };
  if (mode) return parser.parse(source, { ...options, sourceType: mode });
  try {
    return parser.parse(source, { ...options, sourceType: 'module' });
  } catch (moduleError) {
    try {
      return parser.parse(source, { ...options, sourceType: 'commonjs' });
    } catch {
      throw moduleError;
    }
  }
}

function propertyName(member) {
  if (!member.computed) return member.property.name;
  if (member.property.type === 'Literal') return member.property.value;
  return undefined;
}

function memberPath(node) {
  const parts = [];
  while (node?.type === 'MemberExpression') {
    parts.push(propertyName(node));
    node = node.object;
  }
  parts.push(node?.type === 'Identifier' ? node.name : undefined);
  return parts.reverse();
}

// Resolve only local constants and fully known strings. A dynamic component
// makes the whole expression unknown, including both sides of a concatenation.
function staticValue(node, constants) {
  if (!node) return null;
  if (node.type === 'Literal') {
    return ['string', 'number', 'boolean'].includes(typeof node.value) ? node.value : null;
  }
  if (node.type === 'Identifier') return constants.get(node.name) ?? null;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const left = staticValue(node.left, constants);
    const right = staticValue(node.right, constants);
    if (left !== null && right !== null && (typeof left === 'string' || typeof right === 'string')) {
      if (String(left).length + String(right).length <= 8192) return left + right;
    }
  }
  return null;
}

function normalizeEndpoint(value) {
  return value.replace(/\d{10,13}(?=\/|$)/g, '{timestamp}')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '{uuid}')
    .replace(/[0-9a-f]{32,64}(?=\/|$)/gi, '{hash}')
    .replace(/\/\d+(?=\/|$)/g, '/{id}')
    .replace(/[A-Za-z0-9_-]{20,}(?=\/|$)/g, '{token}');
}

function analyze(source, mode) {
  const ast = parse(source, mode);
  const strings = new Set();
  const variables = new Map();
  const result = {
    endpoints: [], strings: [], variables: [], function_calls: [], dynamic_imports: [],
    template_literals: [], concatenated_strings: [], string_builders: {}, prototype_writes: []
  };

  function visit(node, constants, parent) {
    const line = node.loc.start.line;
    if (['Program', 'BlockStatement', 'SwitchStatement', 'CatchClause', 'WithStatement',
         'ForStatement', 'ForOfStatement', 'ForInStatement', 'ClassExpression',
         'ClassDeclaration', 'StaticBlock'].includes(node.type) || node.type.includes('Function')) {
      constants = new Map();
    }
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') {
      const value = staticValue(node.init, constants);
      variables.set(node.id.name, { name: node.id.name, value, line });
      if (parent.kind === 'const') constants.set(node.id.name, value);
    }
    if (node.type === 'Literal' && typeof node.value === 'string' && strings.size < 500) {
      strings.add(node.value);
    }
    if (node.type === 'TemplateLiteral' && result.template_literals.length < 100) {
      result.template_literals.push(node.quasis.map(q => q.value.raw).join('${}'));
    }
    if (node.type === 'BinaryExpression' && node.operator === '+' && result.concatenated_strings.length < 100) {
      const value = staticValue(node, constants);
      if (typeof value === 'string' && value.length > 5) result.concatenated_strings.push(value);
    }
    if (node.type === 'ImportExpression' && result.dynamic_imports.length < 50) {
      const value = staticValue(node.source, constants);
      if (typeof value === 'string') result.dynamic_imports.push(value);
    }
    if (node.type === 'CallExpression') {
      const parts = memberPath(node.callee);
      const name = parts.every(p => typeof p === 'string') ? parts.join('.') : '';
      const args = node.arguments.map(arg => staticValue(arg, constants));
      if (result.function_calls.length < 200) result.function_calls.push({ name, args, line });
      const url = args[0];
      if (['fetch', 'window.fetch', 'globalThis.fetch'].includes(name) &&
          typeof url === 'string' && url && !/[\s\x00-\x1f]/u.test(url)) {
        result.endpoints.push({ original: url, normalized: normalizeEndpoint(url),
          parameters: [], pattern_type: 'static', line, column: node.loc.start.column + 1 });
      }
    }

    if (node.type === 'AssignmentExpression' || node.type === 'UpdateExpression') {
      const target = node.left ?? node.argument;
      if (target.type === 'MemberExpression') {
        const properties = memberPath(target).slice(1);
        const proto = properties.includes('__proto__');
        const constructor = properties.some((part, i) => part === 'constructor' && properties[i + 1] === 'prototype');
        if (proto || constructor) {
          result.prototype_writes.push({
            pattern: proto ? 'proto_direct_assign' : 'constructor_proto',
            severity: 'info', title: 'Prototype property write',
            description: 'Static property write. Review the receiver and input origin.',
            line, column: node.loc.start.column + 1,
            snippet: source.slice(target.start, Math.min(target.end, target.start + 200)),
            recommendation: 'Check whether this mutation is intentional.'
          });
        }
      }
    }

    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const entry of child) if (entry?.type) visit(entry, constants, node);
      } else if (child?.type) {
        visit(child, constants, node);
      }
    }
  }

  visit(ast, new Map(), null);
  result.strings = [...strings];
  result.variables = [...variables.values()];
  return result;
}

if (typeof module !== 'undefined') module.exports = { analyze };

// Keep the stdin/stdout protocol used by the Python patch bundle.
if (typeof module !== 'undefined' && require.main === module) {
  const fs = require('node:fs');
  try {
    const result = analyze(fs.readFileSync(0, 'utf8'));
    console.log(JSON.stringify(process.argv[2] === '--prototype-writes' ? result.prototype_writes : result));
  } catch (error) {
    console.log(JSON.stringify({ error: error.message, fallback: true }));
  }
}
