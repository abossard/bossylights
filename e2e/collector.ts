// A local OpenTelemetry collector of a test (SESSION-LOG), on 127.0.0.1. The engine gives it the spans and the metrics of the session log as OTLP in JSON, after the operator typed its address.
// It counts each connection, also one with no request, so a test sees each use of the network.
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** A span. Its times are in ns since 1970, for which a number has no room. The first span of a trace has no `parent`. */
export type Span = { trace: string; id: string; parent: string | undefined; name: string; start: bigint; end: bigint };

export type Collector = {
  /** The text for the field Collector. */
  address: string;
  /** Emits `request` after each request. */
  heard: EventEmitter;
  /** How many connections it got. */
  connections: () => number;
  /** The name of each header that a request had. */
  headers: () => string[];
  /** The bodies of the requests as text. */
  text: () => string;
  /** Who the requests say that they come from: the attributes of each other resource. */
  resources: () => Array<Record<string, unknown>>;
  spans: () => Span[];
  /** The values of the last request with metrics. The key is the name of the metric, with the values of its attributes at its end: `outputs.press.count 1`. */
  metrics: () => Record<string, number>;
  /** From now on it takes each request and gives no answer, as a computer that goes to sleep, until `answer`. */
  hold: () => void;
  /** It answers the requests that it holds, and each other one. */
  answer: () => void;
  /** How many requests it holds. A request whose connection the engine ended is not one of them. */
  held: () => number;
  /** The collector goes: it ends its connections and takes no other one. */
  close: () => Promise<void>;
};

type Attribute = { key: string; value: Record<string, unknown> };
type Resource = { attributes: Attribute[] };
type SentSpan = { traceId: string; spanId: string; parentSpanId?: string; name: string; startTimeUnixNano: string; endTimeUnixNano: string };
type SentMetric = { name: string; gauge: { dataPoints: Array<{ attributes?: Attribute[]; asDouble?: number; asInt?: string }> } };
type Body = {
  resourceSpans?: Array<{ resource: Resource; scopeSpans: Array<{ spans: SentSpan[] }> }>;
  resourceMetrics?: Array<{ resource: Resource; scopeMetrics: Array<{ metrics: SentMetric[] }> }>;
};

const attributesOf = (attributes: Attribute[] = []) => Object.fromEntries(attributes.map(({ key, value }) => [key, Object.values(value)[0]]));

export async function openCollector(): Promise<Collector> {
  const heard = new EventEmitter();
  const requests: Array<{ headers: string[]; text: string; body: Body }> = [];
  let connections = 0;
  let holds = false;
  /** The answer of each request that the collector holds. */
  const held = new Set<() => void>();
  const server = createServer((request, response) => {
    const parts: Buffer[] = [];
    request.on("data", (part: Buffer) => parts.push(part));
    request.on("end", () => {
      const text = Buffer.concat(parts).toString("utf8");
      const known = request.method === "POST" && ["/v1/traces", "/v1/metrics"].includes(request.url!);
      if (known) requests.push({ headers: Object.keys(request.headers), text, body: JSON.parse(text) as Body });
      const answer = () => void response.writeHead(known ? 200 : 404, { "content-type": "application/json" }).end("{}");
      if (holds) {
        held.add(answer);
        response.on("close", () => held.delete(answer));
      } else answer();
      heard.emit("request");
    });
  });
  server.on("connection", () => { connections += 1; });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const metricsOf = ({ resourceMetrics = [] }: Body) => resourceMetrics.flatMap(({ scopeMetrics }) => scopeMetrics.flatMap(({ metrics }) => metrics));
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    heard,
    connections: () => connections,
    headers: () => [...new Set(requests.flatMap(({ headers }) => headers))].sort(),
    text: () => requests.map(({ text }) => text).join("\n"),
    resources: () => {
      const each = requests.flatMap(({ body: { resourceSpans = [], resourceMetrics = [] } }) => [...resourceSpans, ...resourceMetrics].map(({ resource }) => attributesOf(resource.attributes)));
      return [...new Map(each.map((resource) => [JSON.stringify(resource), resource])).values()];
    },
    spans: () => requests.flatMap(({ body: { resourceSpans = [] } }) => resourceSpans.flatMap(({ scopeSpans }) => scopeSpans.flatMap(({ spans }) => spans))).map((span) => ({
      trace: span.traceId, id: span.spanId, parent: span.parentSpanId || undefined, name: span.name, start: BigInt(span.startTimeUnixNano), end: BigInt(span.endTimeUnixNano),
    })),
    metrics: () => {
      const last = requests.map(({ body }) => metricsOf(body)).filter((metrics) => metrics.length > 0).at(-1) ?? [];
      return Object.fromEntries(last.flatMap(({ name, gauge }) => gauge.dataPoints.map(({ attributes, asDouble, asInt }) => [[name, ...Object.values(attributesOf(attributes))].join(" "), Number(asDouble ?? asInt)])));
    },
    hold: () => { holds = true; },
    answer: () => {
      holds = false;
      held.forEach((answer) => answer());
    },
    held: () => held.size,
    close: async () => {
      if (!server.listening) return;
      const closed = new Promise((ended) => server.close(ended));
      server.closeAllConnections();
      await closed;
    },
  };
}
