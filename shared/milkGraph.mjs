const identifier = /^[a-zA-Z][\w-]{0,39}$/;
const kinds = new Set(['json','text','number','boolean','any']);

export function compileMilkGraph(children) {
  const nodes = [];
  const edges = [];
  const nodeIds = new Set();
  for (const child of children) {
    if (child.tag === 'Connection') {
      edges.push({from:child.attrs.from,to:child.attrs.to});
      continue;
    }
    const {id,title,x,y} = child.attrs;
    if (!identifier.test(id ?? '') || nodeIds.has(id)) throw Error('Milk: Node の ID が不正または重複しています');
    nodeIds.add(id);
    const ports = child.children.map(port => ({
      id:port.attrs.id,type:port.attrs.type || 'any',direction:port.tag === 'InputPort' ? 'input' : 'output',
    }));
    if (ports.some(port => !identifier.test(port.id ?? '') || !kinds.has(port.type)) || new Set(ports.map(port=>port.id)).size !== ports.length) {
      throw Error('Milk: ポートの ID または型を確認してください');
    }
    const coordinate = value => Math.max(0,Math.min(1600,Number(value ?? 0)));
    nodes.push({id,title:title || id,x:coordinate(x),y:coordinate(y),ports});
  }
  if (nodes.length > 48 || edges.length > 96) throw Error('Milk: グラフが大きすぎます');
  const inputs = new Set();
  for (const edge of edges) {
    if (!canConnect(nodes,edge) || inputs.has(edge.to)) throw Error('Milk: 接続先・ポートの方向・型を確認してください');
    inputs.add(edge.to);
  }
  return {nodes,edges};
}

export function canConnect(nodes, edge) {
  function port(endpoint) {
    if (typeof endpoint !== 'string' || endpoint.split('.').length !== 2) return null;
    const [node,id] = endpoint.split('.');
    return nodes.find(item => item.id === node)?.ports.find(item => item.id === id);
  }
  const source = port(edge.from);
  const target = port(edge.to);
  return source?.direction === 'output' && target?.direction === 'input' &&
    (source.type === target.type || source.type === 'any' || target.type === 'any');
}

export function restoreMilkGraph(graph, saved) {
  if (!Array.isArray(saved?.nodes) || !Array.isArray(saved?.edges) || saved.nodes.length > 48 || saved.edges.length > 96) return graph;
  const nodes = graph.nodes.map(node => {
    const savedNode = saved.nodes.find(item => item?.id === node.id);
    if (!Number.isFinite(savedNode?.x) || !Number.isFinite(savedNode?.y)) return node;
    return {...node,x:Math.max(0,Math.min(1400,savedNode.x)),y:Math.max(0,Math.min(1400,savedNode.y))};
  });
  const inputs = new Set();
  const edges = [];
  for (const edge of saved.edges) {
    if (!edge || !canConnect(nodes,edge) || inputs.has(edge.to)) return graph;
    inputs.add(edge.to);
    edges.push({from:edge.from,to:edge.to});
  }
  return {nodes,edges};
}

export function milkExecutionOrder({nodes,edges}) {
  const outgoing = new Map(nodes.map(node=>[node.id,[]]));
  const incoming = new Map(nodes.map(node=>[node.id,0]));
  for (const edge of edges) {
    const from = edge.from.split('.')[0], to = edge.to.split('.')[0];
    outgoing.get(from).push(to);
    incoming.set(to,incoming.get(to)+1);
  }
  const order = nodes.filter(node=>incoming.get(node.id) === 0).map(node=>node.id);
  for (const id of order) {
    for (const to of outgoing.get(id)) {
      incoming.set(to,incoming.get(to)-1);
      if (incoming.get(to) === 0) order.push(to);
    }
  }
  if (order.length !== nodes.length) throw Error('循環する接続があるためグラフを実行できません。');
  return order;
}
