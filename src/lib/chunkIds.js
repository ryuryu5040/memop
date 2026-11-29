// ID の一覧を分割し、PostgREST の絞り込み URL が長くなりすぎないようにする。
export function chunkIds(ids, size) {
  const chunks = [];
  for (let start = 0; start < ids.length; start += size) chunks.push(ids.slice(start, start + size));
  return chunks;
}
