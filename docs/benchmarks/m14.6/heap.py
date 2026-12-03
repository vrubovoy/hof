"""M14.6, the study of memory: heap snapshots of one tab (Chrome, V8) compared.

python3 heap.py summary A.heapsnapshot B.heapsnapshot
    the groups (node type and name) that grew from A to B: count and bytes.
python3 heap.py chains A.heapsnapshot B.heapsnapshot [group ...]
    for objects of B that A did not have (node ids are stable in one tab), the shortest chain of
    strong references from the roots: what holds them.
"""

import json
import sys
from collections import Counter, defaultdict, deque


class Snapshot:
    def __init__(self, path):
        data = json.load(open(path))
        meta = data["snapshot"]["meta"]
        self.strings = data["strings"]
        self.nf = meta["node_fields"]
        self.ef = meta["edge_fields"]
        self.node_types = meta["node_types"][0]
        self.edge_types = meta["edge_types"][0]
        self.nodes = data["nodes"]
        self.edges = data["edges"]
        self.n = len(self.nodes) // len(self.nf)
        i = self.nf.index
        self.t, self.nm, self.id, self.size, self.ec = (
            i("type"), i("name"), i("id"), i("self_size"), i("edge_count"))
        j = self.ef.index
        self.et, self.en, self.eto = j("type"), j("name_or_index"), j("to_node")
        # The first edge of each node.
        self.first = [0] * (self.n + 1)
        width = len(self.nf)
        for k in range(self.n):
            self.first[k + 1] = self.first[k] + self.nodes[k * width + self.ec] * len(self.ef)

    def field(self, k, f):
        return self.nodes[k * len(self.nf) + f]

    def group(self, k):
        kind = self.node_types[self.field(k, self.t)]
        name = self.strings[self.field(k, self.nm)]
        if kind in ("string", "concatenated string", "sliced string", "number", "code"):
            return kind
        if kind == "object" or kind == "native":
            return f"{kind} {name[:60]}"
        return f"{kind} {name[:40]}" if kind in ("closure", "array", "hidden") else kind

    def groups(self):
        count, size = Counter(), Counter()
        for k in range(self.n):
            g = self.group(k)
            count[g] += 1
            size[g] += self.field(k, self.size)
        return count, size

    def ids(self):
        return {self.field(k, self.id): k for k in range(self.n)}

    def edge_name(self, e):
        kind = self.edge_types[self.edges[e + self.et]]
        value = self.edges[e + self.en]
        if kind in ("element", "hidden"):
            return f"[{value}]"
        return self.strings[value] if isinstance(value, int) and value < len(self.strings) else str(value)

    def parents(self):
        """Shortest strong path from the root (node 0) by breadth: parent node and edge."""
        width = len(self.nf)
        parent = [-1] * self.n
        via = [-1] * self.n
        parent[0] = 0
        queue = deque([0])
        while queue:
            k = queue.popleft()
            for e in range(self.first[k], self.first[k + 1], len(self.ef)):
                kind = self.edge_types[self.edges[e + self.et]]
                if kind == "weak" or kind == "shortcut":
                    continue
                to = self.edges[e + self.eto] // width
                if parent[to] == -1:
                    parent[to] = k
                    via[to] = e
                    queue.append(to)
        return parent, via

    def chain(self, k, parent, via, limit=14):
        steps = []
        while k != 0 and parent[k] != -1 and len(steps) < limit:
            steps.append(f"{self.group(k)}")
            steps.append(f"--{self.edge_name(via[k])}-->")
            k = parent[k]
        steps.reverse()
        return " ".join(steps) if parent[k] != -1 else "(не достижим сильными ссылками)"


def summary(a, b):
    ca, sa = a.groups()
    cb, sb = b.groups()
    rows = []
    for g in set(ca) | set(cb):
        rows.append((sb[g] - sa[g], cb[g] - ca[g], g))
    rows.sort(reverse=True)
    total = sum(sb.values()) - sum(sa.values())
    print(f"всего: {sum(sa.values()) / 1024:.0f} → {sum(sb.values()) / 1024:.0f} КБ ({total / 1024:+.0f} КБ)")
    print("| Группа | Объектов, + | Байт, + |")
    print("|---|---|---|")
    for bytes_, count, g in rows[:30]:
        if bytes_ <= 0:
            break
        print(f"| {g} | {count:+} | {bytes_:+} |")


def chains(a, b, wanted):
    old = set(a.ids())
    parent, via = b.parents()
    by_group = defaultdict(list)
    for k in range(b.n):
        if b.field(k, b.id) not in old:
            by_group[b.group(k)].append(k)
    groups = wanted or [g for g, _ in sorted(((g, len(ks)) for g, ks in by_group.items()),
                                               key=lambda x: -x[1])[:12]]
    for g in groups:
        nodes = by_group.get(g, [])
        print(f"\n## {g}: новых {len(nodes)}")
        seen = Counter()
        for k in nodes:
            seen[b.chain(k, parent, via)] += 1
        for text, count in seen.most_common(3):
            print(f"- {count} × {text}")


if __name__ == "__main__":
    what, first, second, *rest = sys.argv[1:]
    a, b = Snapshot(first), Snapshot(second)
    if what == "summary":
        summary(a, b)
    else:
        chains(a, b, rest)
