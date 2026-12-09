------------------------------ MODULE SliceTrace ------------------------------
(***************************************************************************)
(* The trace spec of the simulation harness, finding 9 of                  *)
(* research/simulation-testing.md. Each line of a trace is one action of   *)
(* Slice, in order. TLC accepts the trace when Slice can take each line.   *)
(* When Slice cannot take the next line, TLC reports a deadlock: the trace *)
(* is refused. `npm run model -- --trace <trace.ndjson>` writes            *)
(* TraceData.tla.                                                          *)
(***************************************************************************)
EXTENDS Slice, TraceData

VARIABLE l  \* the number of the next line of the trace

traceVars == <<vars, l>>

\* The last reply that hand h got.
LastReply(h) == replies'[h][Len(replies'[h])]

\* The picture of a Tick line: Master, the latch, the holders, dark, the plays, the six light
\* bytes and the marker of each hand. A trace slot counts from 0, a Slice slot from 1.
Shows(e) ==
    LET s == picture'.st
        f == picture'.frame
    IN  /\ s.master = e.master
        /\ s.latched = e.latched
        /\ Cardinality(s.holding) = e.holders
        /\ Dark(s) = e.dark
        /\ {<<i - 1, s.plays[i].gen, s.plays[i].look>> : i \in {j \in Slots : s.plays[j].look # 0}}
               = e.plays
        /\ e.light = f.light \o f.light
        /\ \A m \in e.marks : s.raw[m.hand] = m.held /\ f.raw[m.hand] = m.byte

ReadLine(e) ==
    CASE e.event = "Send" ->
            /\ e.n = sent[e.hand] + 1
            /\ IF e.cmd = Marker THEN Mark(e.hand) ELSE Send(e.hand, e.cmd)
      [] e.event = "TakeHead" ->
            /\ queue # <<>>
            /\ Head(queue).hand = e.hand
            /\ Head(queue).n = e.n
            /\ TakeHead
            /\ LastReply(e.hand).reply = e.reply
      [] e.event = "Drop" -> Drop(e.hand)
      [] e.event = "TakeDrop" ->
            /\ queue # <<>>
            /\ Head(queue) = [hand |-> e.hand, n |-> 0, cmd |-> Drops]
            /\ TakeHead
      [] e.event = "Tick" -> Tick /\ Shows(e)

TraceInit == Init /\ l = 1

TraceNext ==
    \/ /\ l <= Len(Trace)
       /\ ReadLine(Trace[l])
       /\ l' = l + 1
    \* the trace is read: no deadlock
    \/ /\ l > Len(Trace)
       /\ UNCHANGED traceVars

TraceSpec == TraceInit /\ [][TraceNext]_traceVars

=============================================================================
