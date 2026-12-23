import ts from "typescript";

type Named = ts.FunctionDeclaration | ts.MethodDeclaration;

function parse(source: string): ts.SourceFile {
  return ts.createSourceFile("changed.ts", source, ts.ScriptTarget.ES2022, true);
}

function isNamed(node: ts.Node, name: string): node is Named {
  return (
    (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) &&
    node.name !== undefined &&
    ts.isIdentifier(node.name) &&
    node.name.text === name
  );
}

function findNamed(node: ts.Node, name: string): Named | undefined {
  if (isNamed(node, name)) return node;
  return ts.forEachChild(node, (child) => findNamed(child, name));
}

function forLoops(node: ts.Node): ts.ForStatement[] {
  const found: ts.ForStatement[] = ts.isForStatement(node) ? [node] : [];
  ts.forEachChild(node, (child) => {
    found.push(...forLoops(child));
  });
  return found;
}

function counterNames(loop: ts.ForStatement): Set<string> {
  const init = loop.initializer;
  if (!init || !ts.isVariableDeclarationList(init)) return new Set<string>();
  return new Set(
    init.declarations.flatMap((declaration) =>
      ts.isIdentifier(declaration.name) ? [declaration.name.text] : [],
    ),
  );
}

function isAssignment(kind: ts.SyntaxKind): boolean {
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
}

function isIncrement(kind: ts.SyntaxKind): boolean {
  return kind === ts.SyntaxKind.PlusPlusToken || kind === ts.SyntaxKind.MinusMinusToken;
}

function isWriteTo(node: ts.Node, names: Set<string>): boolean {
  if (ts.isBinaryExpression(node)) {
    return (
      isAssignment(node.operatorToken.kind) &&
      ts.isIdentifier(node.left) &&
      names.has(node.left.text)
    );
  }
  if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
    return (
      isIncrement(node.operator) && ts.isIdentifier(node.operand) && names.has(node.operand.text)
    );
  }
  return false;
}

function writesTo(node: ts.Node, names: Set<string>): boolean {
  if (isWriteTo(node, names)) return true;
  return ts.forEachChild(node, (child) => (writesTo(child, names) ? true : undefined)) === true;
}

export function loopCounterChanged(source: string, functionName: string): boolean {
  const fn = findNamed(parse(source), functionName);
  if (!fn?.body) return false;
  return forLoops(fn.body).some((loop) => writesTo(loop.statement, counterNames(loop)));
}

function ownReturns(node: ts.Node): ts.ReturnStatement[] {
  if (ts.isReturnStatement(node)) return [node];
  if (ts.isFunctionLike(node)) return [];
  const found: ts.ReturnStatement[] = [];
  ts.forEachChild(node, (child) => {
    found.push(...ownReturns(child));
  });
  return found;
}

function returnedName(statement: ts.ReturnStatement): string | undefined {
  const value = statement.expression;
  return value && ts.isIdentifier(value) ? value.text : undefined;
}

export function sameReturnEverywhere(source: string, methodName: string): boolean {
  const method = findNamed(parse(source), methodName);
  if (!method?.body) return false;
  const names = ownReturns(method.body).map(returnedName);
  const first = names[0];
  return names.length >= 2 && first !== undefined && names.every((name) => name === first);
}
