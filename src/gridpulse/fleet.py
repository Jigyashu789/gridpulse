"""Fleet charging optimiser (Python port of web/planner-core.js, cross-checked in tests).

Min-cost flow: source -> vehicle (kWh needed) -> hour (charger kW while plugged in)
-> sink (grid limit kW, cost = price). Successive shortest paths with SPFA, so negative
prices are handled. Hours are hourly slots of a planning horizon; ``day`` is 0 for today and
1 for tomorrow, ``hour`` the local hour.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass

EPS = 1e-9


@dataclass
class Vehicle:
    name: str
    arrive: int
    depart: int
    kwh: float
    kw: float


@dataclass
class Slot:
    day: int
    hour: int
    price: float  # EUR/MWh


class _Edge:
    __slots__ = ("to", "cap", "cost", "flow", "rev")

    def __init__(self, to: int, cap: float, cost: float):
        self.to, self.cap, self.cost, self.flow, self.rev = to, cap, cost, 0.0, None


class MinCostFlow:
    def __init__(self, n: int):
        self.g: list[list[_Edge]] = [[] for _ in range(n)]

    def add_edge(self, u: int, v: int, cap: float, cost: float) -> _Edge:
        a, b = _Edge(v, cap, cost), _Edge(u, 0.0, -cost)
        a.rev, b.rev = b, a
        self.g[u].append(a)
        self.g[v].append(b)
        return a

    def run(self, s: int, t: int) -> float:
        n, total = len(self.g), 0.0
        while True:
            dist, in_q, prev = [float("inf")] * n, [False] * n, [None] * n
            dist[s] = 0.0
            q = deque([s])
            while q:
                u = q.popleft()
                in_q[u] = False
                for e in self.g[u]:
                    if e.cap - e.flow > EPS and dist[u] + e.cost < dist[e.to] - 1e-12:
                        dist[e.to], prev[e.to] = dist[u] + e.cost, e
                        if not in_q[e.to]:
                            in_q[e.to] = True
                            q.append(e.to)
            if dist[t] == float("inf"):
                return total
            push, v = float("inf"), t
            while v != s:
                push = min(push, prev[v].cap - prev[v].flow)
                v = prev[v].rev.to
            if push <= EPS:
                return total
            v = t
            while v != s:
                prev[v].flow += push
                prev[v].rev.flow -= push
                v = prev[v].rev.to
            total += push


def availability(v: Vehicle, slots: list[Slot]) -> list[int]:
    arr_day = 0 if v.arrive >= 12 else 1
    dep_day = 1 if arr_day == 0 and v.depart <= v.arrive else arr_day
    a, d = arr_day * 24 + v.arrive, dep_day * 24 + v.depart
    return [j for j, s in enumerate(slots) if a <= s.day * 24 + s.hour < d]


def optimise(vehicles: list[Vehicle], slots: list[Slot], grid_kw: float) -> dict:
    V, H = len(vehicles), len(slots)
    S, T = 0, V + H + 1
    mcf = MinCostFlow(V + H + 2)
    links: list[dict[int, _Edge]] = []
    for i, v in enumerate(vehicles):
        mcf.add_edge(S, 1 + i, max(0.0, v.kwh), 0.0)
        links.append({j: mcf.add_edge(1 + i, 1 + V + j, v.kw, 0.0) for j in availability(v, slots)})
    for j, s in enumerate(slots):
        mcf.add_edge(1 + V + j, T, grid_kw, s.price / 1000 + j * 1e-9)
    mcf.run(S, T)
    alloc = [[links[i][j].flow if j in links[i] else 0.0 for j in range(H)] for i in range(V)]
    load = [sum(row[j] for row in alloc) for j in range(H)]
    per, total = [], 0.0
    for v, row in zip(vehicles, alloc, strict=True):
        kwh = sum(row)
        cost = sum(kw * s.price / 1000 for kw, s in zip(row, slots, strict=True))
        total += cost
        per.append({"name": v.name, "kwh": round(kwh, 3),
                    "short_kwh": round(max(0.0, v.kwh - kwh), 3), "cost_eur": round(cost, 2),
                    "kw_by_slot": [round(x, 3) for x in row]})
    return {"cost_eur": round(total, 2), "peak_kw": round(max(load, default=0), 3),
            "load_kw": [round(x, 3) for x in load], "vehicles": per}
