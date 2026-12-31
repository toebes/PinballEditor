# Red Baron game definition

This document describes the game language, execution rules, saved game format, Red Baron handlers, and hardware assignments. Explicit behavior calls use `.Run()`.

[Word edition](Red%20Baron%20Game%20Play.docx) | [Example game JSON](../public/red-baron.game.json) | [Proposed JSON schema](pinball-game.schema.json)

Approach: Object oriented, but not very event driven.

Grammar:

```text
<letter>        ::= "a" … "z" | "A" … "Z"
<digit>         ::= "0" … "9"
<identifier>    ::= (<letter> | "_") { <letter> | <digit> | "_" }
<behavior>      ::= "on-" <identifier>
<number>        ::= ["-"] <digit> { <digit> }
<boolean>       ::= "On" | "Off"
<exp>           ::= <boolean>
                  | <number>
                  | <method_call>
                  | <identifier>
                  | <string>
                  | <function_call>
<string>        ::= double-quoted string using JSON string escape rules
<arguments>     ::= <exp> {"," <exp>}
<function_call> ::= <identifier> "(" [<arguments>] ")"
<method_call>   ::= <identifier> "." <identifier>
                    "(" [<arguments>] ")"
<method_stmt>   ::= <method_call> ";"
<if_statement>  ::= "if" <exp> <statement>
                    ["else" <statement> ]
<function_stmt> ::= <function_call> ";"
<statement>     ::= <method_stmt>
                  | <if_statement>
                  | <block>
                  | <function_stmt>
<block>         ::= "{" [<statements>] "}"
<statements>    ::= <statement> { <statement> }
<program>       ::= [ <statements> ]
```

## Program Rules

if, else, On, and Off are reserved in every letter-case combination and cannot be identifiers. IF and Else are keywords; On and Off are boolean literals.

An if condition must evaluate to a boolean. If the condition returns a non-boolean it is treated as Off.

else attaches to the nearest unmatched if.

Whitespace and line breaks have no effect between tokens.

Language identifiers, object references, methods, functions, behaviors, keywords, and boolean literals are case-insensitive. `Show()`, `show()`, `SHOW()`, and `sHOW()` are the same method. Compare ASCII letters without regard to case and preserve entered spelling for editing and display.

```text
<number> evaluates to a value between -1,000,000,000 and 1,000,000,000 inclusive.  Note that it is not possible to assign a negative number to a counter, although a negative value can be used for the Add() method.  Any value outside this range is treated as 0.
```

The `<identifier>.Run()` method will look for a behavior named on-`<identifier>` using a case-insensitive comparison. If the behavior is not found, no action is taken as if the handler were a blank `<program>`. There is one startup behavior on-PowerOn which is implicitly called on program startup before any other functions are explicitly called. If it is not found, then no action is taken as if the handler were a blank `<program>`. The `Run()` method takes no parameters and passes no parameters to the invoked handler and no results are returned. Note that the `Run()` method runs to completion before returning. There are no limitations on recursive calls with the `Run()` call chain which means that infinite recursion is technically possible (but should be avoided at all costs).

All counters default to a value of 0 when created.

All indicators default to a value of Off when created.

A bare identifier used as an argument is a behavior reference. For example, `setMatch(ReplayAward)` records ReplayAward for a later `ReplayAward.Run()` call, which resolves to on-ReplayAward. Behavior-reference names are compared without regard to case.

Any additional parameters to functions are ignored. Incorrect or missing parameter types are treated as Off or 0 as expected by the function.

String literal contents preserve case. `Show()` resolves the supplied appearance name without regard to case. JSON collection and field keys retain their specified spelling and remain case-sensitive. Game names used as identifier values, object names, behavior names, binding references, and appearance names are resolved case-insensitively.

`Add()`, `Set()`, `On()`, and `Off()` do not automatically invoke named behaviors. A behavior runs when explicitly called through `Run()`. The exceptions are automatic on-PowerOn execution and replay callbacks registered with `setMatch()`, which run when a positive `Add()` encounters a configured match.

A string is enclosed in straight double quotes and follows JSON string escape rules, including escaped quotes and backslashes. Escape handler source again when serializing the outer JSON handler string; decode that outer string before parsing source.

## Sensor activation and event ordering

- A sensor generates one activation when its state changes from no ball to ball present. Repeated reports of ball present do not generate additional activations.

- A sensor rearms after its state returns to no ball. A subsequent transition to ball present generates another activation.

- Sensor states continue to be tracked while GameActive is Off, but gameplay activations received in that state are discarded. Starting a game with an already occupied sensor does not create an artificial arrival event.

- The ESP32 assigns incoming activations sequence numbers and processes them in receipt order. Activations received together follow their order within the received packets.

- Each gameplay handler runs to completion before the next incoming event handler starts. Explicit `Run()` calls and configured replay callbacks complete within the current handler.

- The runtime checks GameActive before dispatching each queued gameplay event. After GameOver clears GameActive, subsequent queued gameplay events are discarded.

- Hall detection thresholds, hysteresis, and debounce timing belong to sensor configuration. These dispatch rules operate on the resulting ball-present state.

## Active game state

GameActive is an internal indicator created Off, with neither a hardware mapping nor a touchscreen display binding. The runtime checks it centrally before dispatching gameplay sensor events. Individual scoring handlers do not need to check it.

All PY32 gameplay input activations are ignored while GameActive is Off. They are discarded and are not queued for a later game. Communication replies, firmware-update traffic, debug messages, ring keepalives, sensor acquisition, and display updates continue to be processed. GameStart originates from a touchscreen button on the ESP32.

Gameplay events run to completion in dispatch order. Explicit behavior calls remain available inside the current handler, including replay awards during bonus scoring. GameStart turns GameActive Off before initialization and On after initialization. GameOver checks and clears GameActive before generating the match, so repeated calls while inactive do nothing.

For the current single-player game, the touchscreen GameStart button is enabled only while GameActive is Off. Pressing it invokes `GameStart.Run()`. The UI disables the button for startup processing and throughout active play, then enables it after GameOver finishes. A duplicate Start request while startup or gameplay is in progress is ignored.

## Download format and handler encoding

For readability, handler examples in this document use literal line breaks and indentation inside the displayed quotation marks. They illustrate source text rather than directly copyable JSON strings. The exported UTF-8 JSON still escapes line breaks, tabs, quotes, and backslashes automatically using the encoding rules below.

The exported game download is UTF-8 JSON. The exporter uses a JSON serializer to encode all strings and the loader uses a JSON parser to decode them.

Each Rollovers or Behaviors map value is a JSON string containing program text. Empty handlers are "". Decode JSON strings before parsing handler grammar. Counters and Indicators are arrays of identifier strings.

Normalize handler line endings to LF before export. Inside a JSON string, line breaks are represented as \n, double quotes as \", backslashes as \\, and tabs as \t. Other control characters are escaped according to JSON string rules. The exporter performs escaping automatically.

Preserve handler case, indentation, and line breaks after normalization. Decoding restores the program text, and escaping does not change the program semantics.

JSON keys and string values use straight ASCII double-quote delimiters. Typographic quotes used around handler examples in the Word document are formatting and are not JSON delimiters.

### Example JSON handler map entry

```text
{"Example":"InternalCounter.Add(1);
CheckInternalCounter.Run();"}
```

## Saved game field rules

| Record           | Required content                             | Optional fields and defaults                                                 |
| ---------------- | -------------------------------------------- | ---------------------------------------------------------------------------- |
| Game             | name, formatVersion                          | Counters and Indicators default to []; Rollovers and Behaviors default to {} |
| Counter          | Identifier string in Counters                | Starts at 0; no per-counter fields                                           |
| Indicator        | Identifier string in Indicators              | Starts Off; visual bindings are optional; no handler string                  |
| Rollover / input | Map key and handler string                   | Associated indicator starts Off; use "" for an empty handler                 |
| Behavior         | on-`<identifier>` map key and handler string | Use "" for an empty handler                                                  |

- The game record requires name and formatVersion. Counters and Indicators are optional arrays of identifier strings, each defaulting to []. Rollovers and Behaviors are optional name-to-handler maps, each defaulting to {}. JSON structural field names retain their specified case.
- Set optional `bindings.hardwarePortCount` to specify how many global ports a machine has. A count of 24 allows ports 0–23. Each port can appear in only one hardware binding. When the property is omitted, the editor offers ports 0–17 for new rollovers and playfield indicators and retains existing legacy bindings. The editor moves a legacy top-level count into `bindings` on load. If a file contains both counts, the value in `bindings` takes precedence.
- A hardware entry in `bindings.hardware` can include a `location` such as `"L1"`. Each hole can belong to one port. Playfield indicators use `led` bindings, and backbox indicators use `bindings.display` without a hardware port. Multiple ports may still reference the same rollover. Columns A–L run left to right, and rows 1–9 run from the back of the playfield toward the flippers. Rows 3 and 9 omit columns C, E, and K. Column L has a single hole at L1.
- On import, the editor moves a legacy `sensorLocations` entry to a hardware binding when the rollover and hole identify one free sensor port. Name matching ignores case. Entries with missing ports, multiple possible ports, or conflicting placements remain in the legacy map. To resolve one, set `location` on the intended port in **Bindings** and apply. A matching legacy entry is removed automatically, and a migrated placement stays visible on the playfield.

- Each Counters array entry is an identifier string. The counter starts at 0. Initialization and replay configuration remain in on-PowerOn and on-GameStart.

- Each Indicators array entry declares one logical indicator, initially Off. An indicator does not have a handler string or per-object display field. All indicators support `On()`, `Off()`, `Equals()`, and `Show()`, whether or not they have a visual binding.

- Each Rollovers map key declares one logical input or combined input and indicator. Its string value is the activation program, including "" for an empty program. Any associated indicator starts Off. Hardware-map entries reference the logical name.

- Each Behaviors map key is a behavior name of the form on-`<identifier>`, and its value is the handler string. Empty programs are valid.

- Counter, indicator, and input names follow the identifier grammar and share one namespace. Names must be unique ignoring ASCII case within that namespace. Behavior names occupy a separate namespace, must be unique ignoring case, and follow on-`<identifier>`.

- Logical inputs have no numeric IDs. A hardware port maps directly to a logical name. Multiple ports may share one logical name. Touchscreen GameStart calls `GameStart.Run()` through its UI binding.

- A bare behavior reference is valid without a separate object declaration. `ReplayAward.Run()` resolves to on-ReplayAward. A missing named behavior performs no action under the existing `Run()` rule.

- Display placement is defined by touchscreen bindings. Per-object id, name, display, device, and onActivate fields are removed from logical declarations. Map keys supply names and map values contain handler source.

- Missing required fields, duplicate names, incorrect types, invalid identifiers, and invalid handler syntax prevent loading. Counter, indicator, and rollover names share a case-insensitive namespace. Behavior names have a separate case-insensitive namespace. References to undeclared state objects prevent loading; missing named behaviors retain the no-op rule.

- Unknown fields produce a warning and are ignored. Field defaults apply only when optional fields are absent. Invalid parameters within valid handler programs continue to follow the existing runtime conversion rules.

- The proposed UTF-8 JSON schema and Red Baron game JSON use the agreed arrays, handler maps, and shared-port appearance bindings. In-progress game state is not stored. Tweening is deferred.

## JSON

## Red Baron object definitions

### Counters

```text
Counters : [
```

### Game Counter

number of games remaining. The game is normally composed of 5 balls/rounds.

```text
"GameCounter",
```

### Ball Counter

increments up to the number of balls per game

```text
"BallCounter",
```

### Score Counter

accumulates the players score

```text
"ScoreCounter",
```

### Bonus Counter

accumulates the players bonus up to a max of 19,000 in increments of 1,000.  
Starts the game at 0.
When the ball drains, the Bonus Counter is added to the Score Counter by decrementing down the Bonus Counter to 0 1,000 at a time adding 1,000 to the Score Counter.

```text
"BonusCounter",
```

### Internal Counter

Used for choosing when to light 1000 when lit. Retains value across games. Initialized to random value.

```text
"InternalCounter",
```

### Match Value

Used for matching the end game score for free game bonus

```text
"MatchValue"
```

```text
],
```

### Indicators

```text
"Indicators": [
```

### Game is Active

Indicator – controls whether any of the controls are active and responded to

```text
“GameActive”,
```

### Same Player Shoots Again

indicator - starts ball/round OFF

```text
"ShootAgain",
```

### Bonus Doubler

indicator - starts ball/round OFF

```text
"BonusDoubler",
```

### 1000 when Lit

indicator - starts ball/round OFF

```text
"ThousandWhenLit",
```

### Ramp - Special when Lit

indicator -starts ball/round OFF

```text
"RampSpecialWhenLit",
```

### Ramp - 5000 when Lit

indicator - starts ball/round OFF

```text
"Ramp5000WhenLit"
```

```text
],
```

### Indicators with Rollover

```text
"Rollovers": {
```

### Extra Ball When Lit - Shared Indicator and Rollover

ExtraBallWhenLit is one logical rollover for the fitted left extra-ball lane, mapped to global port 1. The right lane is absent. Its handler sets ShootAgain On when ExtraBallWhenLit is On.
Indicator - starts ball/round OFF
set Same Player Shoots Again ON

```text
"ExtraBallWhenLit":
"if  ExtraBallWhenLit.Equals(On) {
        ShootAgain.On();
    }",
```

### Ramp 500 Rollover

Indicator - starts ball/round ON

if 500 Rollover ON then
set 500 Rollover OFF
set 5000 when Lit ON
Add 500 to Score Counter

else if 5000 when Lit ON then
set 5000 when Lit OFF
set Special when Lit ON
Add 5000 to Score Counter

else if Special when Lit ON then
Increment the Game Counter

```text
"Ramp500Rollover":
"if RampSpecialWhenLit.Equals(On) {
    GameCounter.Add(1);
} else if Ramp5000WhenLit.Equals(On) {
    ScoreCounter.Add(5000);
    Ramp5000WhenLit.Off();
    RampSpecialWhenLit.On();
    Ramp500Rollover.Show("Special");
} else {
    ScoreCounter.Add(500);
    Ramp5000WhenLit.On();
    Ramp500Rollover.Show("5000");
}",
```

### A Rollover

Indicator starts ball/round OFF

if A Rollover OFF then
Add 1000 to Score Counter
Set A Rollover ON
on-ACE

```text
"ARollover":
"if ARollover.Equals(Off) {
         ScoreCounter.Add(1000);
         ARollover.On();
         ACE.Run();
      }",
```

### C Rollover

Indicator starts ball/round OFF

if C Rollover OFF then
Add 1000 to Score Counter
Set C Rollover ON
on-ACE

```text
"CRollover":
"if CRollover.Equals(Off) {
         ScoreCounter.Add(1000);
         CRollover.On();
         ACE.Run();
       }",
```

### E Rollover

Indicator starts ball/round OFF

if E Rollover OFF then
Add 1000 to Score Counter
Set E Rollover ON
on-ACE

```text
"ERollover":
"if ERollover.Equals(Off) {
         ScoreCounter.Add(1000);
         ERollover.On();
         ACE.Run();
       }",
```

### Rollovers and Buttons

### Ball Drain

adds (Bonus Counter multiplied by Bonus Doubler) to the score
sets Bonus Counter to 0

if Same Player Shoots Again is OFF, then
increments the Ball Counter

if ball 6 (game over), then
on-GameOver

```text
"BallDrain":
"if BonusDoubler.Equals(On) {
    BonusCounter.AddBonus(ScoreCounter, 1000, 250, 2);
} else {
    BonusCounter.AddBonus(ScoreCounter, 1000, 250);
}
BonusDoubler.Off();

ARollover.Off();
CRollover.Off();
ERollover.Off();
ExtraBallWhenLit.Off();
RampSpecialWhenLit.Off();
Ramp5000WhenLit.Off();
Ramp500Rollover.Show("500");

if ShootAgain.Equals(Off)
    BallCounter.Add(1);

if BallCounter.Equals(5) {
    BonusDoubler.On();
}
if BallCounter.Equals(6) {
    GameOver.Run();
}",
```

### Entry Ramp Rollover

set Same Player Shoots Again OFF

```text
"EntryRampRollover":
"ShootAgain.Off();",
```

### Top Center - Advance Rollover

Add 1000 to Bonus Counter
if Internal Counter in (4, 8, 10) then turn ON 1000 when Lit

```text
"TopCenterAdvRollover":
"BonusCounter.Add(1000);
      InternalCounter.Add(1);
      CheckInternalCounter.Run();",
```

### Middle Center - Advance Rollover

Add 1000 to Bonus Counter
if Internal Counter in (4, 8, 10) then turn ON 1000 when Lit

```text
"MiddleCenterAdvRollover":
"BonusCounter.Add(1000);
      InternalCounter.Add(1);
      CheckInternalCounter.Run();",
```

### Top Lane - Left Advance Rollover

Add 1000 to Bonus Counter
Add 1000 to Score Counter

```text
"TopLaneLeftAdvRollover":
"BonusCounter.Add(1000);
      ScoreCounter.Add(1000);",
```

### Top Lane - Right Advance Rollover

Add 1000 to Bonus Counter
Add 1000 to Score Counter

```text
"TopLaneRightAdvRollover":
"BonusCounter.Add(1000);
      ScoreCounter.Add(1000);",
```

### Bottom Lane - Left Advance Rollover

Add 1000 to Bonus Counter
Add 1000 to Score Counter

```text
"BottomLaneLeftAdvRollover":
"BonusCounter.Add(1000);
      ScoreCounter.Add(1000);",
```

### Bottom Lane - Right Advance Rollover

Add 1000 to Bonus Counter
Add 1000 to Score Counter

```text
"BottomLaneRightAdvRollover":
"BonusCounter.Add(1000);
      ScoreCounter.Add(1000);",
```

### Left Propeller

if 1000 when Lit ON then
Add 1000 to Score Counter
else
add 100 to Score Counter

```text
"LeftPropeller":
"ScoreCounter.Add(100);
      if ThousandWhenLit.Equals(On)
         ScoreCounter.Add(900);",
```

### Right Propeller

if 1000 when Lit ON then
Add 1000 to Score Counter
else
add 100 to Score Counter

```text
"RightPropeller":
"ScoreCounter.Add(100);
      if ThousandWhenLit.Equals(On)
         ScoreCounter.Add(900);"
```

Touchscreen GameStart binding
The ESP32 touchscreen button invokes `GameStart.Run()` when enabled. GameStart has no PY32 input ID or node/port assignment.

```text
},
```

### Behaviors

```text
"Behaviors": {
```

### on-ACE

if A Rollover ON and C Rollover ON and E Rollover ON then
Set Left Extra Ball When Lit ON
Set Right Extra Ball When Lit ON
Set A Rollover OFF
Set C Rollover OFF
Set E Rollover OFF

```text
"on-ACE":
"if ARollover.Equals(On)
            if CRollover.Equals(On)
               if ERollover.Equals(On)
              {
                  ExtraBallWhenLit.On();
                  ARollover.Off();
                  CRollover.Off();
                  ERollover.Off();
                }",
```

### on-PowerOn

Initialize InternalCounter to a random number from 0-9

```text
"on-PowerOn":
"InternalCounter.Set(Random(0,9));
ScoreCounter.setMatch(ReplayAward);
ScoreCounter.setMinMatch(100000);
ScoreCounter.setMatchDigits(4,5);
ScoreCounter.addMatchValue(1);
ScoreCounter.addMatchValue(35);
ScoreCounter.addMatchValue(63);",
```

### on-GameOver

Handle all game over tasks

```text
"on-GameOver":
"if GameActive.Equals(On) {
          GameActive.Off();
     MatchValue.Set(Random(0,9));
     if MatchValue.Equals(ScoreCounter.GetDigits(2,2)) {
         GameCounter.Add(1);
     }
      }",
```

### on-GameStart

Handle all game startup Tasks

```text
"on-GameStart":
"GameActive.Off();
      if GameCounter.Equals(0) {
          GameCounter.Set(1);
       }
      GameCounter.Add(-1);
      BonusCounter.LimitTo(19000);
      ScoreCounter.Set(0);
      BonusCounter.Set(0);
      BonusDoubler.Off();
      ARollover.Off();
      CRollover.Off();
      ERollover.Off();
      ShootAgain.Off();
      BallCounter.Set(1);
      CheckInternalCounter.Run();
      ExtraBallWhenLit.Off();
      RampSpecialWhenLit.Off();
      Ramp5000WhenLit.Off();
      Ramp500Rollover.Show("500");
      GameActive.On();",
```

### on-CheckInternalCounter

Set 1000 when lit according to internal counter state

```text
"on-CheckInternalCounter":
"if InternalCounter.Equals(10) {
         InternalCounter.Set(0);
     }
      if InternalCounter.Equals(0) {
         ThousandWhenLit.On();
      }
      else if InternalCounter.Equals(4) {
         ThousandWhenLit.On();
      }
      else if InternalCounter.Equals(8) {
         ThousandWhenLit.On();
     }
    else {
         ThousandWhenLit.Off();
     }

if ThousandWhenLit.Equals(On) {
    LeftPropeller.On();
    RightPropeller.On();
} else {
    LeftPropeller.Off();
    RightPropeller.Off();
}",
```

### on-ReplayAward

Award a free game

```text
"on-ReplayAward":
"GameCounter.Add(1);"
```

```text
}
```

## ObjectType: Indicators/Rollover

Note: Invalid parameters default to 0 at runtime with no error given.

### Methods:

| Return Type | Method              | Description                                                             |
| ----------- | ------------------- | ----------------------------------------------------------------------- |
| void        | `On()`              | Turns the rollover LED on. `On()` is equivalent to `Show("On")`         |
| void        | `Off()`             | Turns the rollover LED off.<br>`Off()` is equivalent to `Show("Off")`,  |
| `<boolean>` | `Equals(<boolean>)` | Test if the state of the LED. Any non-boolean value is treated as Off   |
| void        | `Show(<string>)`    | selects a named appearance on every hardware port mapped to the object. |

### Shared appearances and Show()

`Show("Off")` sets the logical indicator state to Off. Every other requested appearance sets the state to On, including unknown names that fall back to the On appearance. Appearance lookup is case-insensitive. `On()` and `Off()` remain aliases for `Show("On")` and `Show("Off")`. Each call replaces the previous appearance or animation across all mapped ports.

These logical state rules apply to all Indicators and indicator-capable Rollovers, including internal indicators with no mapped hardware. `Equals()` tests logical state, independently of color or sensor occupancy.

An indicator with neither a hardware mapping nor a touchscreen display binding is internal and produces no visual output. Its state and methods continue to work. A hardware mapping produces LED output; an explicit touchscreen binding produces UI output. Neither mapping is required for declaration or logical operation.

`Show(<string>)` selects a named appearance on every hardware port mapped to the object. `On()` is equivalent to `Show("On")`, and `Off()` to `Show("Off")`. Each call overrides the previous appearance or animation across all mapped ports. Each port resolves the name using its own appearance mappings and its own On fallback.

`Run()` retains its named-behavior meaning. `Show()`, `On()`, and `Off()` do not invoke named behaviors. `On()` and `Show("On")` set logical state On. `Off()` and `Show("Off")` set logical state Off.

Black is #000000. The debug value #010101 is not Black. Support the supplied common CSS color names, hexadecimal colors such as #000000, and `rgb()` colors such as `RGB(0,0,0)`. CSS color names are case-insensitive; logical names and appearance keys are also case-insensitive. `Show("On")`, `Show("on")`, and `Show("ON")` select the same appearance. Reject duplicate appearance keys differing only in case.

Example device appearances are "On": "White", "Off": "Black", and "Active": "Red". A Cycle appearance contains a sequence of colors and uses the same tweening as the Tree. Its exact timing, interpolation, easing, repetition, and JSON sequence fields remain to be taken from the Tree definition.

## ObjectType: Counter

Note: Invalid parameters default to 0 at runtime with no error given.

Counters are stored as a 32 bit unsigned integer with a default LimitTo value of 1,000,000,000.

Any non-numeric parameters are coerced to be a numeric 0 silently.

### Addition and match evaluation

For configured match digits starting at position s and ending at position e, the maximum internal positive addition is 10^(s-1). Extract the comparison value using `floor(score / 10^(s-1)`) modulo 10^(e-s+1). These formulas describe runtime behavior and do not add arithmetic operators to the handler grammar.

`Add(amount)` evaluates its argument once and processes a positive amount internally in steps no larger than that maximum, followed by any smaller remainder. Apply existing counter limits to each step. Compare the actual counter value before and after each step. Stop when the amount is consumed or the counter reaches its ceiling.

After each step, run the registered match behavior if the selected digits changed, the resulting counter value is at least setMinMatch, and the new selected digits equal a registered match value. Complete the callback before processing the next step. No award occurs when clamping leaves the counter unchanged.

`Set()` changes the counter without awarding replays. Negative and zero `Add()` amounts do not award replays. A counter without replay configuration retains its existing counter behavior. Replays are triggered by entering a matching digit band, with no once-per-game suppression.

With `setMatchDigits(4,5)`, `Add(5000)` uses five additions of 1000. A change from 100500 to 101500 enters pattern 01 and awards a game. With `setMatchDigits(2,3)`, `Add(50)` uses five additions of 10.

### Replay configuration defaults and validation

Replay checking starts disabled. It becomes eligible only when a callback reference, a valid digit range, and at least one registered match value are present. Existing minimum-score and digit-transition checks still apply.

`setMatch(name)` replaces the callback reference. A missing or invalid reference clears it. A valid behavior reference whose on-`<name>` behavior is absent follows the existing `Run()` rule and does nothing.

`setMinMatch(value)` defaults to 0. Supplied numeric values are clamped to 0 through 1,000,000,000, subject to the existing language rule that out-of-range numeric literals evaluate to 0. Missing or nonnumeric arguments become 0.

`setMatchDigits(start,end)` accepts integer positions 1 through 10 inclusive, with start less than or equal to end. Invalid or missing positions leave the previous digit configuration unchanged. The endpoints are inclusive and counted from the right.

`addMatchValue(value)` accepts a nonnegative integer within the language numeric range that fits the selected digit width. Invalid or missing arguments are ignored. Duplicate registrations have no effect. Values cannot be registered before a valid digit range is selected.

Changing the digit range retains registered values that fit the new width and discards values that do not fit.

`clearMatchValues()` removes all registered match values while retaining the callback reference, minimum score, and digit range. It takes no arguments and returns no value. Extra arguments to all replay configuration methods are ignored under the general language rule.

Each `Add()` invocation uses a snapshot of its replay configuration, including callback reference, minimum, digit range, and match values. Callback changes to that configuration take effect on the next `Add()` invocation, including a nested `Add()`, and do not change the outer invocation snapshot.

If a callback changes the scoring counter value, the next internal addition starts from the updated actual value. The outer `Add()` retains its remaining unprocessed award and continues subject to the current counter limits. For example, if 4,000 points remain when the callback calls `Set(0)`, those remaining points are applied starting from zero. `Set()` itself does not award replays.

Example configuration sequence remains `setMatch(ReplayAward)`, `setMinMatch(100000)`, `setMatchDigits(4,5)`, followed by `addMatchValue(1)`, `addMatchValue(35)`, and `addMatchValue(63)`.

### Score replay matching

The Counter object supports optional score replay matching. Red Baron awards an additional game at 101,000, 135,000, and 163,000 points using the configuration in on-PowerOn. The same digit pattern repeats in later hundred-thousand cycles when the minimum-score condition is satisfied.

### Timed bonus collection with AddBonus()

`AddBonus(destination, step, intervalMs, multiplier)` transfers points from the source counter to the destination over time. destination is a counter reference, step is a positive integer maximum source decrement per tick, and intervalMs is a positive integer interval in milliseconds. multiplier is a positive integer and defaults to 1 when omitted.

```text
BonusCounter.AddBonus(ScoreCounter, 1000, 250);
BonusCounter.AddBonus(ScoreCounter, 1000, 250, 5);
```

AddBonus argument defaults

A missing destination or a destination that is not a counter makes the call do nothing and return immediately. If source and destination resolve to the same counter, the call also does nothing. These checks use case-insensitive counter identity. An invalid call does not start a timer or change either counter.

A missing, nonnumeric, zero, or negative step uses 1000. A missing, nonnumeric, zero, or negative intervalMs uses 250 milliseconds. A missing, nonnumeric, zero, or negative multiplier uses 1. Each argument is defaulted independently. Additional arguments are ignored.

These method-specific defaults take precedence over the general invalid-parameter conversion rules. Arguments are evaluated once and the validated settings remain fixed for that payout. Existing loading rules for unresolved state-object references still apply.

The first tick occurs after intervalMs, then every intervalMs while points remain. Each tick subtracts the smaller of step and the remaining source value and calls `destination.Add()` with that amount multiplied by multiplier. A final remainder smaller than step transfers in full. Source and destination displays reflect each tick. A zero source completes immediately.

The multiplier is fixed for the transfer. Source and destination counter limits continue to apply. `destination.Add()` uses its existing replay stepping and callbacks, even when the multiplied award exceeds a replay step.

The current handler waits at `AddBonus()` until completion, while the runtime continues processing communication, ring keepalives, display updates, and incoming gameplay event arrivals. `AddBonus()` does not dispatch another gameplay handler concurrently.

If any gameplay activation arrives during payout, immediately cancel the timer, drain the remaining source bonus to zero, and award the remaining value using the same multiplier through `destination.Add()`. Complete its replay callbacks and finish the current handler before dispatching the incoming event. All arriving events retain receipt order and the normal GameActive dispatch check.

Timer cancellation and completion prevent any later tick from awarding the remainder twice. If final-ball processing turns GameActive Off, the normal dispatch rules discard queued gameplay activations after the current handler finishes.

Red Baron uses step 1000 and intervalMs 250, with multiplier 2 when BonusDoubler is On and 1 otherwise. The doubler is turned Off only after `AddBonus()` returns. Ball-number advancement and GameOver follow payout completion.

A bare identifier argument is resolved according to the called method. `AddBonus()` expects a declared counter reference; `setMatch()` expects a behavior reference. References use case-insensitive lookup.

The language grammar already permits method calls with these arguments. `AddBonus()` is a Counter method returning no value. No in-progress transfer state is written to the downloaded game definition.

### Methods:

| Return Type | Method                                          | Description                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| void        | `Set(<exp>)`                                    | Set to value. Note that the value must be clamped to any LimitTo ranges set. Attempting to set the counter to a negative value or no value passed will silently set it to 0.                                                                                                                                                                                                                             |
| `<number>`  | `Get()`                                         | Get the value of a counter                                                                                                                                                                                                                                                                                                                                                                               |
| void        | `Add(<exp>)`                                    | Add number to value. Note that if a positive argument would cause the counter to exceed a limit set with LimitTo, the counter is set to the LimitTo value. If a negative argument added to the counter would take it below 0, the counter is set to zero. Any missing values are treated as 0                                                                                                            |
| void        | `LimitTo(<number>)`                             | Sets the maximum value a counter can reach. Once the max has been hit, any subsequent additions do not increase the value. By default all values get a corresponding lower limit of 0. Lowering the LimitTo value clamps any current value to the new LimitTo value. Under no circumstances can the LimitTo value be greater than 1,000,000,000. Any value less than 1 or missing value is treated as 1. |
| `<boolean>` | `Equals(<exp>)`                                 | Tests if current value equal to passed in value. Any non-numeric argument or missing arguments is silently treated as 0                                                                                                                                                                                                                                                                                  |
| `<number>`  | `GetDigits(<number>,<number>)`                  | Extracts the numeric value corresponding to the digits starting and ending at the given positions counted from the right starting at 1. Any digits not present are treated as 0. i.e. if the value is 42, a `GetDigits(2,3)` would return 4.                                                                                                                                                             |
| void        | `setMatch(<identifier>)`                        | records the behavior reference to run on a match. `setMatch(ReplayAward)` calls `ReplayAward.Run()`, resolving to on-ReplayAward when a score match is achieved.                                                                                                                                                                                                                                         |
| void        | `setMinMatch(<number>)`                         | sets the minimum resulting counter value eligible for a match. Red Baron uses 100000.                                                                                                                                                                                                                                                                                                                    |
| void        | `setMatchDigits(<number>,<number>)`             | selects the starting and ending decimal digit positions, counted from the right starting at 1, with both endpoints included. Positions 4 through 5 select the thousands and ten-thousands digits.                                                                                                                                                                                                        |
| void        | `addMatchValue(<number>)`                       | registers an additional comparison value. Values 1, 35, and 63 represent the two-digit patterns 01, 35, and 63. Duplicate values form one entry.                                                                                                                                                                                                                                                         |
| void        | `clearMatchValues()`                            | Removes all registered match values. Retains the callback, minimum score, and digit range. Extra arguments are ignored.                                                                                                                                                                                                                                                                                  |
| void        | `AddBonus(<identifier>, <exp>, <exp>, [<exp>])` | Timed transfer to a counter. Arguments are destination, maximum step, interval in milliseconds, and optional positive integer multiplier defaulting to 1. Gameplay arrivals finish the remaining payout immediately. See timed transfer rules.                                                                                                                                                           |

## ObjectType: Handler

Note: No parameters are passed nor are any returned

### Methods:

| Return Type | Method  | Description                                                                                                                |
| ----------- | ------- | -------------------------------------------------------------------------------------------------------------------------- |
| void        | `Run()` | Executes the program associated with the object by looking up the object as on-`<identifier>`. Any parameters are ignored. |

## System Functions:

Note: Invalid parameters default to 0 at runtime with no error given.

### Methods:

| Return Type | Function               | Description                                                                                                                                                                          |
| ----------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<number>`  | `Random(<exp>, <exp>)` | Generate a random integer between the two arguments inclusive. If the second argument is less than the first argument, the arguments are swapped before generating a random integer. |

## Hardware and display bindings

- Display and action bindings use the case-sensitive JSON key `ID` for the touchscreen item's identifier. The editor reads older `element` keys and exports them as `ID`. If both are present, `ID` takes precedence.
- Hardware bindings use `object` for the mapped rollover or indicator. The editor converts older hardware `name` keys to `object` on load. If both are present, `object` takes precedence.

- Optional `bindings.backboxImage` stores the 800 × 480 backbox artwork as an embedded image data URL. The Simulator exports the chosen crop as JPEG and displays the existing touchscreen bindings over the artwork.
- A display binding can include a `region` with integer `x`, `y`, `width`, and `height` in backbox pixels. Coordinates start at the top left. The rectangle must fit inside the 800 × 480 backbox. Right-click empty backbox space and choose **Add** to draw a rectangle. New rectangles have names such as `Box1` and can omit `object` until assigned to a counter or indicator.
- A display binding's optional `label` appears above its value. Choose **Edit** under **Display Region Actions** to change the label or leave it blank to hide it. An empty string is saved for a hidden label. Older files with the six standard Red Baron displays gain labeled regions on load. Their element identifiers, object assignments, and any existing regions are preserved.
- Choose **Edit** on an indicator region to set `onText` and `offText`. Missing values display **On** and **Off**. A blank **Off text** saves an empty string and leaves the value area empty when the indicator is off.
- In the Simulator, drag an existing region to move it, or select it and drag its lower-right handle to resize it. Arrow keys move the selected region and Shift+arrow keys resize it.
- Right-click an empty region and choose an unplaced object from **Counters** or **Indicators**. For an assigned region, **Unplace from backbox** clears the assignment and keeps the rectangle. **Delete** removes the region.

- Bindings are maintained separately from game rules and refer to objects by their logical names using case-insensitive comparison. This lets the same game logic use a different wiring layout.

- Each hardware-map device entry maps one global port to a name declared in Rollovers or Indicators. Multiple distinct ports may share one name. A combined sensor and LED entry uses that port for both functions. An independently controlled LED uses a different logical name.

- A sensor binding specifies its object name, global hardware port number, and activation type. Activation means the no-ball to ball-present transition defined in the sensor dispatch rules. Indicator On and Off state remains independent of sensor occupancy.

- Each device entry stores appearance mappings under modes. A static mapping is a single CSS color string. On defaults to White (#FFFFFF), Off defaults to Black (#000000), and an unknown requested appearance falls back to the On mapping for that entry.

- Hardware ports use continuous zero-based numbering across the ring. The first PY32 provides ports 0 through 5, the second 6 through 11, the third 12 through 17, and the fourth 18 through 23. Programs, saved bindings, and the editor use global port numbers. The ESP32 translates port p to node address `floor(p / 6)` + 1 and local protocol port p modulo 6. Logical object names remain independent of hardware port assignments. Logical inputs have no numeric IDs.

- A touchscreen display binding references a counter or indicator by logical name. Counters display their current value; indicators display their logical state. A touchscreen binding counts as an explicit visual mapping even when no PY32 hardware port is mapped. Layout and styling belong to UI configuration.

- GameStart is bound to a touchscreen button that invokes `GameStart.Run()`. It has no hardware port assignment. For the current single-player implementation the button is disabled during startup and active play and enabled after GameOver completes.

- The field-summary table describes logical declarations. Physical inputs use global hardware ports in the hardware map. Touchscreen actions use UI bindings. Internal state and behavior-only names need no physical binding.

- Validate declared names, installed global port ranges, CSS color strings, and touchscreen references. Multiple ports may share one name while logical object declarations remain unique.

## Loader rules for name maps

Reject duplicate map keys before a JSON parser can discard them, including exact duplicates and names differing only by ASCII case. Counter names, Indicators entries, and rollover keys must be unique across their shared namespace. Behavior keys must be unique in their separate namespace. Preserve entered spelling but resolve language names case-insensitively. Multiple hardware entries may refer to the same logical name.

## Red Baron assigned hardware and touchscreen

This layout uses 16 of the available 18 global ports, following document order after skipping touchscreen and internal items. Ports 16 and 17 are spare. Only the left extra-ball lane is fitted.

GameCounter, BallCounter, ScoreCounter, BonusCounter, MatchValue, and BonusDoubler have touchscreen display bindings. InternalCounter and GameActive are internal. ShootAgain uses a playfield LED.

ThousandWhenLit remains an internal scoring indicator. CheckInternalCounter also updates both propeller LEDs to White when it is On and Black when it is Off.

Ramp5000WhenLit and RampSpecialWhenLit remain internal rule indicators. Ramp500Rollover uses appearances 500, 5000, and Special. The ramp handler tests Special first, then 5000, then the base stage, because `Show()` keeps its logical indicator On.

Initial configurable colors are White and Black for ordinary On and Off, Lime for ramp 500, Blue for ramp 5000, and Red for ramp Special. BallDrain and EntryRampRollover use sensor-only entries.

Touchscreen element identifiers below are proposed names for UI integration. GameStart binds startButton to `GameStart.Run()`, enabled while inactive and disabled during startup and active play.

The JSON includes all documented rollover handlers and behaviors, replay configuration, and AddBonus payout. Physical execution requires the planned loader and language runtime.

| Global port      | Logical object             | Function   |
| ---------------- | -------------------------- | ---------- |
| 0                | ShootAgain                 | led        |
| 1                | ExtraBallWhenLit           | sensorLed  |
| 2                | Ramp500Rollover            | sensorLed  |
| 3                | ARollover                  | sensorLed  |
| 4                | CRollover                  | sensorLed  |
| 5                | ERollover                  | sensorLed  |
| 6                | BallDrain                  | sensor     |
| 7                | EntryRampRollover          | sensor     |
| 8                | TopCenterAdvRollover       | sensorLed  |
| 9                | MiddleCenterAdvRollover    | sensorLed  |
| 10               | TopLaneLeftAdvRollover     | sensorLed  |
| 11               | TopLaneRightAdvRollover    | sensorLed  |
| 12               | BottomLaneLeftAdvRollover  | sensorLed  |
| 13               | BottomLaneRightAdvRollover | sensorLed  |
| 14               | LeftPropeller              | sensorLed  |
| 15               | RightPropeller             | sensorLed  |
| 16               | Spare                      | Unassigned |
| 17               | Spare                      | Unassigned |
| Displayed object | Touchscreen element        |            |
| GameCounter      | credits                    |            |
| BallCounter      | ballNumber                 |            |
| ScoreCounter     | score                      |            |
| BonusCounter     | bonus                      |            |
| MatchValue       | matchValue                 |            |
| BonusDoubler     | bonusDoubler               |            |

## TODO Actions:

## Game Rules

Add optional multiplayer support in a future revision. In games supporting multiplayer, pressing GameStart adds another player to the play queue. Rotate turns by ball number, for example Player 1 ball 1, Player 2 ball 1, Player 3 ball 1, then Player 1 ball 2. Define per-player score and game-state storage, player enrollment, and extra-ball turn handling when implementing this feature. The current single-player UI keeps GameStart disabled during an active game.

## Saved game definition

Verify the assigned global ports and proposed touchscreen element identifiers against the machine and UI.

Implement and test the loader and execution engine with the generated Red Baron JSON and proposed schema.

Specify the Tree tweening definition and JSON representation for animated appearances such as Cycle.

## Editor compatibility

Older imported JSON and browser drafts are upgraded from `.Activate()` to `.Run()` outside quoted strings. New blocks and exports use `.Run()`. Sensor activation and the existing `bindings.actions[].activate` metadata field retain their physical-event and saved-format meanings; the referenced touchscreen behavior is now called with `.Run()`.

### Sensor arrival timing

Each physical sensor accepts at most one arrival every 100 ms. Earlier repeat arrivals are discarded without running the handler or interrupting a bonus payout; they are not queued and do not extend the interval. Different ports, including ports sharing a logical rollover name, have independent intervals. A new game clears the intervals. A held ball still requires departure and rearrival. The limit applies to sensor activations, not individual Add calls: one accepted activation may award 5,000 points in full.
