-------------------------------- MODULE Slice --------------------------------
(***************************************************************************)
(* The engine command queue and the Phase 3 slice (docs/design/port.md).   *)
(* Hands send commands. One queue gives them to the engine in send order.  *)
(* A tick paints a frame from the state. A query reads the last picture.   *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets, TLC

CONSTANTS
    Hands,      \* the clients, written as model values
    Pads,       \* the looks that a pad press can ask for; one of them is not saved
    Levels,     \* the Master levels that a hand can send
    PLAYS,      \* the largest number of plays at one time
    MaxCommands \* the largest number of commands that all hands send together, without markers

\* Blackout and the latch use 1 for on and 0 for off. TLC cannot compare TRUE with a number.
ON == 1
OFF == 0

\* The saved looks. Each look is the bytes of one RGB pixel at full Master.
Base == [l \in {1, 2} |-> IF l = 1 THEN <<255, 128, 0>> ELSE <<0, 0, 255>>]
Saved == DOMAIN Base
Unlit == <<0, 0, 0>>

\* The marker of the contract. It is a raw hold on an unpatched channel.
MARK == 77

Slots == 1..PLAYS
NoPlay == [look |-> 0, gen |-> 0]
MaxGen == MaxCommands
MaxN == MaxCommands + 1   \* the largest number of sends of one hand: its commands and its marker

Commands ==
         [kind : {"StartLook"}, arg : Pads]
    \cup [kind : {"SetMaster"}, arg : Levels]
    \cup [kind : {"Blackout", "SetBlackoutLatch"}, arg : {ON, OFF}]

\* The marker is a raw hold on the own unpatched channel of the hand. A hand sends it last.
Marker == [kind |-> "SetChannel", arg |-> MARK]

\* The command that the engine gets when a hand disconnects. The hand gets no reply.
Drops == [kind |-> "Drops", arg |-> 0]

Replies ==
         [kind : {"Accepted"}, why : {""}, play : {<<0, 0>>}]
    \cup [kind : {"Started"}, why : {""}, play : Slots \X (1..MaxGen)]
    \cup [kind : {"Refused"}, why : {"NoSuchLook", "PlayFull"}, play : {<<0, 0>>}]

Accepted == [kind |-> "Accepted", why |-> "", play |-> <<0, 0>>]
Refused(why) == [kind |-> "Refused", why |-> why, play |-> <<0, 0>>]
Started(slot, gen) == [kind |-> "Started", why |-> "", play |-> <<slot, gen>>]

VARIABLES
    st,         \* the engine state
    queue,      \* the single command queue: [hand, n, cmd]
    sent,       \* the commands that each hand sent
    connected,  \* the hands that did not drop
    replies,    \* the replies that each hand got, in the order of receipt
    taken,      \* ghost: the commands of each hand that the engine took
    markerAt,   \* ghost: the send number of the marker of each hand, 0 if there is none
    pressed,    \* ghost: the look of the latest press that the engine started, 0 if there is none
    picture     \* the last painted picture: the state, the frame and the ghost variables

vars == <<st, queue, sent, connected, replies, taken, markerAt, pressed, picture>>

-----------------------------------------------------------------------------
(* Calculations on the engine state.                                       *)

Max(S) == CHOOSE x \in S : \A y \in S : y <= x
Min(S) == CHOOSE x \in S : \A y \in S : x <= y

\* The output is dark while the latch is on or while any hand holds Blackout.
Dark(s) == s.latched \/ s.holding # {}

\* The look of the play that has the highest generation. The latest press wins (LTP).
Winner(s) ==
    LET live == {i \in Slots : s.plays[i].look # 0}
    IN  IF live = {} THEN 0
        ELSE s.plays[CHOOSE i \in live :
                        s.plays[i].gen = Max({s.plays[j].gen : j \in live})].look

\* One rounding: round half up. A tie cannot occur, because 255 is odd.
Scale(b, m) == (b * m + 127) \div 255

BaseOf(look) == IF look = 0 THEN Unlit ELSE Base[look]

\* The light bytes of a look under Master level m.
Shown(look, m) == [i \in 1..3 |-> Scale(BaseOf(look)[i], m)]

\* The slot for a press. It is the slot of the same look if that look plays. Otherwise it is
\* the first free slot. It is 0 when no slot is free.
SlotFor(s, look) ==
    LET same == {i \in Slots : s.plays[i].look = look}
        free == {i \in Slots : s.plays[i].look = 0}
    IN  IF same # {} THEN Min(same)
        ELSE IF free # {} THEN Min(free)
        ELSE 0

\* The result of command c from hand h: the new state and the reply.
Take(s, h, c) ==
    CASE c.kind = "StartLook" ->
            IF c.arg \notin Saved THEN [st |-> s, reply |-> Refused("NoSuchLook")]
            ELSE LET slot == SlotFor(s, c.arg)
                     gen == s.gen + 1
                 IN  IF slot = 0 THEN [st |-> s, reply |-> Refused("PlayFull")]
                     ELSE [st |-> [s EXCEPT !.plays[slot] = [look |-> c.arg, gen |-> gen],
                                            !.gen = gen],
                           reply |-> Started(slot, gen)]
      [] c.kind = "SetMaster" ->
            [st |-> [s EXCEPT !.master = c.arg], reply |-> Accepted]
      [] c.kind = "Blackout" ->
            [st |-> [s EXCEPT !.holding = IF c.arg = ON THEN @ \cup {h} ELSE @ \ {h}],
             reply |-> Accepted]
      [] c.kind = "SetBlackoutLatch" ->
            [st |-> [s EXCEPT !.latched = (c.arg = ON)], reply |-> Accepted]
      [] c.kind = "SetChannel" ->
            [st |-> [s EXCEPT !.raw[h] = c.arg], reply |-> Accepted]
      [] c.kind = "Drops" ->
            [st |-> [s EXCEPT !.holding = @ \ {h}], reply |-> Accepted]

\* The frame as the spec defines it. Under Blackout the frame is dark. Otherwise it is the base under Master.
\* The raw hold on the marker channel of each hand goes dark under Blackout too.
Frame(s) ==
    [light |-> [i \in 1..3 |-> IF Dark(s) THEN 0 ELSE Scale(BaseOf(Winner(s))[i], s.master)],
     raw   |-> [h \in Hands |-> IF Dark(s) THEN 0 ELSE s.raw[h]]]

\* The frame as the tick makes it, in three stages: the Mixer, then Master, then Blackout.
Mix(s) == [light |-> BaseOf(Winner(s)), raw |-> s.raw]
ApplyMaster(f, m) == [f EXCEPT !.light = [i \in 1..3 |-> Scale(f.light[i], m)]]
ApplyBlackout(f, dark) ==
    IF dark THEN [light |-> Unlit, raw |-> [h \in Hands |-> 0]] ELSE f
Paint(s) == ApplyBlackout(ApplyMaster(Mix(s), s.master), Dark(s))

Snapshot == [st |-> st, frame |-> Paint(st), taken |-> taken, pressed |-> pressed]

-----------------------------------------------------------------------------
(* Actions.                                                                *)

Start ==
    [master |-> 255, latched |-> FALSE, holding |-> {},
     plays |-> [i \in Slots |-> NoPlay], gen |-> 0, raw |-> [h \in Hands |-> 0]]

Init ==
    /\ st = Start
    /\ queue = <<>>
    /\ sent = [h \in Hands |-> 0]
    /\ connected = Hands
    /\ replies = [h \in Hands |-> <<>>]
    /\ taken = [h \in Hands |-> 0]
    /\ markerAt = [h \in Hands |-> 0]
    /\ pressed = 0
    /\ picture = [st |-> Start, frame |-> Paint(Start),
                  taken |-> [h \in Hands |-> 0], pressed |-> 0]

\* The commands that the hands in S sent, without markers.
RECURSIVE CommandsSent(_)
CommandsSent(S) ==
    IF S = {} THEN 0
    ELSE LET h == CHOOSE x \in S : TRUE
         IN  sent[h] - (IF markerAt[h] = 0 THEN 0 ELSE 1) + CommandsSent(S \ {h})

\* A hand sends a command. It stops when it sends its marker.
Send(h, c) ==
    /\ h \in connected
    /\ markerAt[h] = 0
    /\ CommandsSent(Hands) < MaxCommands
    /\ sent' = [sent EXCEPT ![h] = @ + 1]
    /\ queue' = Append(queue, [hand |-> h, n |-> sent[h] + 1, cmd |-> c])
    /\ UNCHANGED <<st, connected, replies, taken, markerAt, pressed, picture>>

\* A hand sends its marker after all its commands.
Mark(h) ==
    /\ h \in connected
    /\ markerAt[h] = 0
    /\ sent' = [sent EXCEPT ![h] = @ + 1]
    /\ markerAt' = [markerAt EXCEPT ![h] = sent[h] + 1]
    /\ queue' = Append(queue, [hand |-> h, n |-> sent[h] + 1, cmd |-> Marker])
    /\ UNCHANGED <<st, connected, replies, taken, pressed, picture>>

\* A hand drops. The engine gets this after the commands that the hand sent.
Drop(h) ==
    /\ h \in connected
    /\ connected' = connected \ {h}
    /\ queue' = Append(queue, [hand |-> h, n |-> 0, cmd |-> Drops])
    /\ UNCHANGED <<st, sent, replies, taken, markerAt, pressed, picture>>

\* The engine takes the first command of the queue and sends a reply to its hand.
TakeHead ==
    /\ queue # <<>>
    /\ LET e == Head(queue)
           r == Take(st, e.hand, e.cmd)
       IN  /\ st' = r.st
           /\ queue' = Tail(queue)
           /\ IF e.cmd.kind = "Drops"
                 THEN UNCHANGED <<replies, taken>>
                 ELSE /\ replies' = [replies EXCEPT ![e.hand] =
                                        Append(@, [n |-> e.n, reply |-> r.reply])]
                      /\ taken' = [taken EXCEPT ![e.hand] = @ + 1]
           /\ pressed' = IF r.reply.kind = "Started" THEN e.cmd.arg ELSE pressed
    /\ UNCHANGED <<sent, connected, markerAt, picture>>

\* A tick paints a frame from the state. A query returns this picture.
Tick ==
    /\ picture' = Snapshot
    /\ UNCHANGED <<st, queue, sent, connected, replies, taken, markerAt, pressed>>

Next ==
    \/ \E h \in Hands, c \in Commands : Send(h, c)
    \/ \E h \in Hands : Mark(h)
    \/ \E h \in Hands : Drop(h)
    \/ TakeHead
    \/ Tick

Spec == Init /\ [][Next]_vars

Symmetry == Permutations(Hands)

-----------------------------------------------------------------------------
(* Invariants and properties.                                              *)

Bytes == 0..255

TypeOK ==
    /\ st \in [master : Levels \cup {255}, latched : BOOLEAN, holding : SUBSET Hands,
               plays : [Slots -> [look : Saved, gen : 1..MaxGen] \cup {NoPlay}],
               gen : 0..MaxGen, raw : [Hands -> {0, MARK}]]
    /\ queue \in Seq([hand : Hands, n : 0..MaxN, cmd : Commands \cup {Marker, Drops}])
    /\ sent \in [Hands -> 0..MaxN]
    /\ connected \subseteq Hands
    /\ replies \in [Hands -> Seq([n : 1..MaxN, reply : Replies])]
    /\ taken \in [Hands -> 0..MaxN]
    /\ markerAt \in [Hands -> 0..MaxN]
    /\ pressed \in {0} \cup Saved
    /\ picture.frame \in [light : [1..3 -> Bytes], raw : [Hands -> Bytes]]

\* DP1.1: each hand gets one reply for each command, in the send order of that hand.
RepliesInSendOrder ==
    \A h \in Hands :
        /\ Len(replies[h]) = taken[h]
        /\ taken[h] <= sent[h]
        /\ \A i \in 1..Len(replies[h]) : replies[h][i].n = i

\* The frame in the picture is the frame that its state gives.
FrameIsAFunctionOfState == picture.frame = Frame(picture.st)

\* Under Blackout every light byte is 0. The marker channel is 0 too.
BlackoutDark ==
    Dark(picture.st) =>
        /\ \A i \in 1..3 : picture.frame.light[i] = 0
        /\ \A h \in Hands : picture.frame.raw[h] = 0

\* Blackout never changes Master. Blackout off gives back the values that Master scaled.
TakesBlackout ==
    queue # <<>> /\ Head(queue).cmd.kind \in {"Blackout", "SetBlackoutLatch", "Drops"}
BlackoutKeepsMaster == TakeHead /\ TakesBlackout => st'.master = st.master
LitShowsMaster ==
    ~Dark(picture.st) =>
        picture.frame.light = Shown(Winner(picture.st), picture.st.master)
MasterKeptUnderBlackout == [][BlackoutKeepsMaster]_vars /\ []LitShowsMaster

\* A refused command does not change the state.
IsRefused ==
    queue # <<>> /\ Take(st, Head(queue).hand, Head(queue).cmd).reply.kind = "Refused"
RefusalChangesNothing == [][TakeHead /\ IsRefused => st' = st /\ pressed' = pressed]_vars

\* No play has generation 0.
GenerationNeverZero ==
    /\ \A i \in Slots : st.plays[i].look # 0 => st.plays[i].gen # 0
    /\ \A h \in Hands : \A i \in 1..Len(replies[h]) :
           replies[h][i].reply.kind = "Started" => replies[h][i].reply.play[2] # 0

\* No two Started replies hold the same play.
StartedReplies ==
    UNION {{<<h, i>> : i \in {j \in 1..Len(replies[h]) :
                                 replies[h][j].reply.kind = "Started"}} : h \in Hands}
PlayIdsUnique ==
    \A a, b \in StartedReplies :
        a # b => replies[a[1]][a[2]].reply.play # replies[b[1]][b[2]].reply.play

\* A picture that shows the marker of a hand also shows every command that the hand sent before the marker.
\* Like the contract, this check reads the held value and not the frame byte.
MarkerHoldsAllBefore ==
    \A h \in Hands : picture.st.raw[h] = MARK => picture.taken[h] >= markerAt[h]

\* The latest pad press wins. The light shows its look under Master.
LatestPressWins ==
    /\ Winner(st) = pressed
    /\ ~Dark(picture.st) => picture.frame.light = Shown(picture.pressed, picture.st.master)

=============================================================================
