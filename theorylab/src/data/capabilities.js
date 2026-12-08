// Generated from the feature and issue inventory at repository commit 1a5b456.
export const CAPABILITIES = Object.freeze([
  {
    "id": "A01",
    "group": "Engine, commands and scale",
    "title": "Computed frames",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Sources offer channel values; one mixer computes each frame afresh.",
    "labTest": "change the virtual time and source set; assert the frame is recomputed rather than retained.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#26",
        "url": "https://github.com/abossard/bossylights/issues/26"
      },
      {
        "label": "#30",
        "url": "https://github.com/abossard/bossylights/issues/30"
      },
      {
        "label": "#100",
        "url": "https://github.com/abossard/bossylights/issues/100"
      },
      {
        "label": "#103",
        "url": "https://github.com/abossard/bossylights/issues/103"
      },
      {
        "label": "#104",
        "url": "https://github.com/abossard/bossylights/issues/104"
      },
      {
        "label": "#131",
        "url": "https://github.com/abossard/bossylights/issues/131"
      },
      {
        "label": "#247",
        "url": "https://github.com/abossard/bossylights/issues/247"
      },
      {
        "label": "#250",
        "url": "https://github.com/abossard/bossylights/issues/250"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/100",
      "https://github.com/abossard/bossylights/issues/103",
      "https://github.com/abossard/bossylights/issues/104",
      "https://github.com/abossard/bossylights/issues/131",
      "https://github.com/abossard/bossylights/issues/247",
      "https://github.com/abossard/bossylights/issues/250",
      "https://github.com/abossard/bossylights/issues/26",
      "https://github.com/abossard/bossylights/issues/30"
    ]
  },
  {
    "id": "A02",
    "group": "Engine, commands and scale",
    "title": "Admission and refusal",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Invalid commands and exhausted resources are refused without partial changes.",
    "labTest": "submit an invalid address, unknown field and full queue; assert the reason, project and next frame.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#118",
        "url": "https://github.com/abossard/bossylights/issues/118"
      },
      {
        "label": "#153",
        "url": "https://github.com/abossard/bossylights/issues/153"
      },
      {
        "label": "#181",
        "url": "https://github.com/abossard/bossylights/issues/181"
      },
      {
        "label": "#190",
        "url": "https://github.com/abossard/bossylights/issues/190"
      },
      {
        "label": "#312",
        "url": "https://github.com/abossard/bossylights/issues/312"
      },
      {
        "label": "#524",
        "url": "https://github.com/abossard/bossylights/issues/524"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/118",
      "https://github.com/abossard/bossylights/issues/153",
      "https://github.com/abossard/bossylights/issues/181",
      "https://github.com/abossard/bossylights/issues/190",
      "https://github.com/abossard/bossylights/issues/312",
      "https://github.com/abossard/bossylights/issues/524"
    ]
  },
  {
    "id": "A03",
    "group": "Engine, commands and scale",
    "title": "Cutoff and concurrent edits",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "A press before the wake cutoff reaches that wake; an edit or device open must not block it.",
    "labTest": "park a simulated open, send value 91 on both sides of the cutoff and assert the corresponding first eligible frames.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#165",
        "url": "https://github.com/abossard/bossylights/issues/165"
      },
      {
        "label": "#174",
        "url": "https://github.com/abossard/bossylights/issues/174"
      },
      {
        "label": "#178",
        "url": "https://github.com/abossard/bossylights/issues/178"
      },
      {
        "label": "#200",
        "url": "https://github.com/abossard/bossylights/issues/200"
      },
      {
        "label": "#530",
        "url": "https://github.com/abossard/bossylights/issues/530"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/165",
      "https://github.com/abossard/bossylights/issues/174",
      "https://github.com/abossard/bossylights/issues/178",
      "https://github.com/abossard/bossylights/issues/200",
      "https://github.com/abossard/bossylights/issues/530"
    ]
  },
  {
    "id": "A04",
    "group": "Engine, commands and scale",
    "title": "Coherent snapshots",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "State and project are published as one moment.",
    "labTest": "interleave an output removal with snapshot publication; assert no picture combines an old output state with a new project. The reported byte can currently disagree with the wire: [#634](https://github.com/abossard/bossylights/issues/634). Also [#130](https://github.com/abossard/bossylights/issues/130), [#158](https://github.com/abossard/bossylights/issues/158), [#163](https://github.com/abossard/bossylights/issues/163).",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#634",
        "url": "https://github.com/abossard/bossylights/issues/634"
      },
      {
        "label": "#130",
        "url": "https://github.com/abossard/bossylights/issues/130"
      },
      {
        "label": "#158",
        "url": "https://github.com/abossard/bossylights/issues/158"
      },
      {
        "label": "#163",
        "url": "https://github.com/abossard/bossylights/issues/163"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/130",
      "https://github.com/abossard/bossylights/issues/158",
      "https://github.com/abossard/bossylights/issues/163",
      "https://github.com/abossard/bossylights/issues/634"
    ]
  },
  {
    "id": "A05",
    "group": "Engine, commands and scale",
    "title": "Scale and bounds",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "Target: 1,024 x 512 channels, 16 outputs and bounded work; current engine has 64 universes.",
    "labTest": "Check 524,287 as the highest address. Check 16 routes and the refusal of a 17th output. Check the limit of 10,922 cells in an effect.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "channel-model.md:53-68",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/docs/design/channel-model.md#L53-L68"
      },
      {
        "label": "effects.md:323-328",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/docs/design/effects.md#L323-L328"
      },
      {
        "label": "#24",
        "url": "https://github.com/abossard/bossylights/issues/24"
      },
      {
        "label": "#255",
        "url": "https://github.com/abossard/bossylights/issues/255"
      },
      {
        "label": "#318",
        "url": "https://github.com/abossard/bossylights/issues/318"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/24",
      "https://github.com/abossard/bossylights/issues/255",
      "https://github.com/abossard/bossylights/issues/318"
    ]
  },
  {
    "id": "A06",
    "group": "Engine, commands and scale",
    "title": "Window and engine lifetimes",
    "productStatus": "B/R",
    "verification": "R",
    "summary": "Closing a window must not stop the engine.",
    "labTest": "disconnect a simulated view, advance frames, reconnect and assert current state. This does not prove process isolation.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#107",
        "url": "https://github.com/abossard/bossylights/issues/107"
      },
      {
        "label": "#121",
        "url": "https://github.com/abossard/bossylights/issues/121"
      },
      {
        "label": "#148",
        "url": "https://github.com/abossard/bossylights/issues/148"
      },
      {
        "label": "#208",
        "url": "https://github.com/abossard/bossylights/issues/208"
      },
      {
        "label": "#268",
        "url": "https://github.com/abossard/bossylights/issues/268"
      },
      {
        "label": "e2e/shell.spec.ts:299-324",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/e2e/shell.spec.ts#L299-L324"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/107",
      "https://github.com/abossard/bossylights/issues/121",
      "https://github.com/abossard/bossylights/issues/148",
      "https://github.com/abossard/bossylights/issues/208",
      "https://github.com/abossard/bossylights/issues/268"
    ]
  },
  {
    "id": "A07",
    "group": "Engine, commands and scale",
    "title": "Real-time delivery",
    "productStatus": "B/H",
    "verification": "H",
    "summary": "A browser scheduler cannot prove hardware latency, sleep/wake behavior or no glitches.",
    "labTest": "run the actual engine and rig, capture input-to-wire timing and exercise unplug and sleep/wake; report measured limits rather than inventing a fixed target.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#23",
        "url": "https://github.com/abossard/bossylights/issues/23"
      },
      {
        "label": "#27",
        "url": "https://github.com/abossard/bossylights/issues/27"
      },
      {
        "label": "#32",
        "url": "https://github.com/abossard/bossylights/issues/32"
      },
      {
        "label": "#281",
        "url": "https://github.com/abossard/bossylights/issues/281"
      },
      {
        "label": "#375",
        "url": "https://github.com/abossard/bossylights/issues/375"
      },
      {
        "label": "#632",
        "url": "https://github.com/abossard/bossylights/issues/632"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/23",
      "https://github.com/abossard/bossylights/issues/27",
      "https://github.com/abossard/bossylights/issues/281",
      "https://github.com/abossard/bossylights/issues/32",
      "https://github.com/abossard/bossylights/issues/375",
      "https://github.com/abossard/bossylights/issues/632"
    ]
  },
  {
    "id": "A08",
    "group": "Engine, commands and scale",
    "title": "Connection limits and failures",
    "productStatus": "B/R",
    "verification": "R",
    "summary": "Connection limits and failures",
    "labTest": "model 63 ordinary clients plus the reserved app place, reject the next connection, and reject an oversized message without changing lighting state. Actual browser close reasons require a real socket test.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#112",
        "url": "https://github.com/abossard/bossylights/issues/112"
      },
      {
        "label": "#368",
        "url": "https://github.com/abossard/bossylights/issues/368"
      },
      {
        "label": "#550",
        "url": "https://github.com/abossard/bossylights/issues/550"
      },
      {
        "label": "#566",
        "url": "https://github.com/abossard/bossylights/issues/566"
      },
      {
        "label": "#587",
        "url": "https://github.com/abossard/bossylights/issues/587"
      },
      {
        "label": "#663",
        "url": "https://github.com/abossard/bossylights/issues/663"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/112",
      "https://github.com/abossard/bossylights/issues/368",
      "https://github.com/abossard/bossylights/issues/550",
      "https://github.com/abossard/bossylights/issues/566",
      "https://github.com/abossard/bossylights/issues/587",
      "https://github.com/abossard/bossylights/issues/663"
    ]
  },
  {
    "id": "B01",
    "group": "Tempo, timecode, songs and recording",
    "title": "Tap clock",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "One clock drives every play; taps align it, and two taps take tempo control.",
    "labTest": "Two taps at 0 and 750 ms set 80 BPM. A bounce under 200 ms does not change tempo.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#45",
        "url": "https://github.com/abossard/bossylights/issues/45"
      },
      {
        "label": "#169",
        "url": "https://github.com/abossard/bossylights/issues/169"
      },
      {
        "label": "#241",
        "url": "https://github.com/abossard/bossylights/issues/241"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/169",
      "https://github.com/abossard/bossylights/issues/241",
      "https://github.com/abossard/bossylights/issues/45"
    ]
  },
  {
    "id": "B02",
    "group": "Tempo, timecode, songs and recording",
    "title": "Beat/bar launch",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Beat/bar launch",
    "labTest": "request a play between beats; assert Waiting until the next boundary and Playing on that boundary, without retroactively changing an emitted frame.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#73",
        "url": "https://github.com/abossard/bossylights/issues/73"
      },
      {
        "label": "#169",
        "url": "https://github.com/abossard/bossylights/issues/169"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/169",
      "https://github.com/abossard/bossylights/issues/73"
    ]
  },
  {
    "id": "B03",
    "group": "Tempo, timecode, songs and recording",
    "title": "Ordered tempo feeds",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "The first locked feed in the configured list drives the clock; Tap may be last.",
    "labTest": "`[Audio, Tap]`, loss and recovery; assert driver and phase transitions, plus refusal of a repeated feed.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#216",
        "url": "https://github.com/abossard/bossylights/issues/216"
      },
      {
        "label": "#242",
        "url": "https://github.com/abossard/bossylights/issues/242"
      },
      {
        "label": "#243",
        "url": "https://github.com/abossard/bossylights/issues/243"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/216",
      "https://github.com/abossard/bossylights/issues/242",
      "https://github.com/abossard/bossylights/issues/243"
    ]
  },
  {
    "id": "B04",
    "group": "Tempo, timecode, songs and recording",
    "title": "Audio beat calculation",
    "productStatus": "B calculation/D integration/E",
    "verification": "E",
    "summary": "Audio beat calculation",
    "labTest": "inject the documented synthetic clicks: the fifth at 2,760 ms locks at 93.75 BPM with confidence 100; assert a simultaneous press is not lost.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "tempo-feeds.md:416-468",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/docs/design/tempo-feeds.md#L416-L468"
      },
      {
        "label": "#35",
        "url": "https://github.com/abossard/bossylights/issues/35"
      },
      {
        "label": "#240",
        "url": "https://github.com/abossard/bossylights/issues/240"
      },
      {
        "label": "#243",
        "url": "https://github.com/abossard/bossylights/issues/243"
      },
      {
        "label": "#575",
        "url": "https://github.com/abossard/bossylights/issues/575"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/240",
      "https://github.com/abossard/bossylights/issues/243",
      "https://github.com/abossard/bossylights/issues/35",
      "https://github.com/abossard/bossylights/issues/575"
    ]
  },
  {
    "id": "B05",
    "group": "Tempo, timecode, songs and recording",
    "title": "Real audio capture",
    "productStatus": "N/H",
    "verification": "H",
    "summary": "Synthetic samples do not prove device permissions, capture timestamps or music detection.",
    "labTest": "use the intended macOS loopback and real music, measure sound-to-output delay and missed/doubled beats.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#244",
        "url": "https://github.com/abossard/bossylights/issues/244"
      },
      {
        "label": "#245",
        "url": "https://github.com/abossard/bossylights/issues/245"
      },
      {
        "label": "#246",
        "url": "https://github.com/abossard/bossylights/issues/246"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/244",
      "https://github.com/abossard/bossylights/issues/245",
      "https://github.com/abossard/bossylights/issues/246"
    ]
  },
  {
    "id": "B06",
    "group": "Tempo, timecode, songs and recording",
    "title": "Generic timecode following",
    "productStatus": "D/R",
    "verification": "R",
    "summary": "The timeline follows a selected source; detailed formats and offsets lack a spec.",
    "labTest": "inject already-decoded positions and assert the displayed show position follows only the selected source. Do not treat this as a format decoder.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#95",
        "url": "https://github.com/abossard/bossylights/issues/95"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/95"
    ]
  },
  {
    "id": "B07",
    "group": "Tempo, timecode, songs and recording",
    "title": "MTC, LTC and Art-Net timecode",
    "productStatus": "N/H",
    "verification": "H",
    "summary": "A self-contained page cannot prove actual signal decoding and synchronization.",
    "labTest": "feed each real source, including seeks and loss, once its format and offset contract is specified.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#95",
        "url": "https://github.com/abossard/bossylights/issues/95"
      },
      {
        "label": "#645",
        "url": "https://github.com/abossard/bossylights/issues/645"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/645",
      "https://github.com/abossard/bossylights/issues/95"
    ]
  },
  {
    "id": "B08",
    "group": "Tempo, timecode, songs and recording",
    "title": "Selected-deck position",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "Selected-deck position",
    "labTest": "on the followed deck, seek from red directly to blue past white; assert no white contribution is emitted. Pause and seek again; assert the sampled destination holds. Manual and Blackout still win.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#217",
        "url": "https://github.com/abossard/bossylights/issues/217"
      },
      {
        "label": "#645",
        "url": "https://github.com/abossard/bossylights/issues/645"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/217",
      "https://github.com/abossard/bossylights/issues/645"
    ]
  },
  {
    "id": "B09",
    "group": "Tempo, timecode, songs and recording",
    "title": "VirtualDJ integration",
    "productStatus": "N/H",
    "verification": "H",
    "summary": "Fake JSON does not prove real deck coherence, discovery or cue signals.",
    "labTest": "use two real VirtualDJ decks and the independent receiver; compare both deck states and all 320 DDP bytes through seek, loop, loss and reconnect.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#52",
        "url": "https://github.com/abossard/bossylights/issues/52"
      },
      {
        "label": "#642",
        "url": "https://github.com/abossard/bossylights/issues/642"
      },
      {
        "label": "#643",
        "url": "https://github.com/abossard/bossylights/issues/643"
      },
      {
        "label": "#646",
        "url": "https://github.com/abossard/bossylights/issues/646"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/52",
      "https://github.com/abossard/bossylights/issues/642",
      "https://github.com/abossard/bossylights/issues/643",
      "https://github.com/abossard/bossylights/issues/646"
    ]
  },
  {
    "id": "B10",
    "group": "Tempo, timecode, songs and recording",
    "title": "Song/show identity",
    "productStatus": "D/R",
    "verification": "R",
    "summary": "One identified song has one show; title alone is not identity.",
    "labTest": "two songs with the same title retain separate associations; an unchanged renamed file retains its association. Tag-edit and loss policies remain open.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#96",
        "url": "https://github.com/abossard/bossylights/issues/96"
      },
      {
        "label": "#644",
        "url": "https://github.com/abossard/bossylights/issues/644"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/644",
      "https://github.com/abossard/bossylights/issues/96"
    ]
  },
  {
    "id": "B11",
    "group": "Tempo, timecode, songs and recording",
    "title": "Analysis and sections",
    "productStatus": "D/R",
    "verification": "R",
    "summary": "Analysis and sections",
    "labTest": "inject a known beat grid, energy curve and sections; split, move and merge an edge, then assert section boundaries and references. This does not prove real-music analysis.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#47",
        "url": "https://github.com/abossard/bossylights/issues/47"
      },
      {
        "label": "#96",
        "url": "https://github.com/abossard/bossylights/issues/96"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/47",
      "https://github.com/abossard/bossylights/issues/96"
    ]
  },
  {
    "id": "B12",
    "group": "Tempo, timecode, songs and recording",
    "title": "Song timeline and media",
    "productStatus": "D/R",
    "verification": "R",
    "summary": "Recorded and Show rows sit against a waveform and can be muted independently.",
    "labTest": "mute Show and assert the lower source appears while Recorded remains independently controllable. Real audio/video codec support is not established.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#85",
        "url": "https://github.com/abossard/bossylights/issues/85"
      },
      {
        "label": "#96",
        "url": "https://github.com/abossard/bossylights/issues/96"
      },
      {
        "label": "#98",
        "url": "https://github.com/abossard/bossylights/issues/98"
      },
      {
        "label": "#99",
        "url": "https://github.com/abossard/bossylights/issues/99"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/85",
      "https://github.com/abossard/bossylights/issues/96",
      "https://github.com/abossard/bossylights/issues/98",
      "https://github.com/abossard/bossylights/issues/99"
    ]
  },
  {
    "id": "B13",
    "group": "Tempo, timecode, songs and recording",
    "title": "Record and replay commands",
    "productStatus": "N/E",
    "verification": "E",
    "summary": "Recording stores timed commands, including fader moves, rather than rendered channel snapshots; replay uses Show rank.",
    "labTest": "Record a pad and a fader pass. Replay them at the same virtual times. Hold one Manual channel. Release it and assert that the value from replay returns. Test mute and Undo last pass.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#94",
        "url": "https://github.com/abossard/bossylights/issues/94"
      },
      {
        "label": "controls.md:1435-1449",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/docs/design/controls.md#L1435-L1449"
      },
      {
        "label": "theory.md:333-350",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/docs/design/theory.md#L333-L350"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/94"
    ]
  },
  {
    "id": "B14",
    "group": "Tempo, timecode, songs and recording",
    "title": "Autopilot and never-dark",
    "productStatus": "N/R",
    "verification": "R",
    "summary": "Rules select looks by section and fit; manual wins.",
    "labTest": "inject a deterministic selection for a known section and assert the selected look, manual override and fallback when no rule/show/hand contributes. The actual selection algorithm is not fully specified.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#86",
        "url": "https://github.com/abossard/bossylights/issues/86"
      },
      {
        "label": "#87",
        "url": "https://github.com/abossard/bossylights/issues/87"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/86",
      "https://github.com/abossard/bossylights/issues/87"
    ]
  },
  {
    "id": "B15",
    "group": "Tempo, timecode, songs and recording",
    "title": "Ableton Link",
    "productStatus": "N/H",
    "verification": "H",
    "summary": "A local clock mock cannot prove network Link interoperability.",
    "labTest": "compare tempo and phase with another Link application.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#53",
        "url": "https://github.com/abossard/bossylights/issues/53"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/53"
    ]
  },
  {
    "id": "C01",
    "group": "Fixture metadata and patch",
    "title": "Fixture library",
    "productStatus": "B QLC+/E",
    "verification": "E",
    "summary": "Fixture library",
    "labTest": "import a fixture with one valid and one invalid mode; assert search finds the valid mode and the failure names the invalid one. OFL/GDTF support is not established.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#41",
        "url": "https://github.com/abossard/bossylights/issues/41"
      },
      {
        "label": "#108",
        "url": "https://github.com/abossard/bossylights/issues/108"
      },
      {
        "label": "#127",
        "url": "https://github.com/abossard/bossylights/issues/127"
      },
      {
        "label": "#132",
        "url": "https://github.com/abossard/bossylights/issues/132"
      },
      {
        "label": "#133",
        "url": "https://github.com/abossard/bossylights/issues/133"
      },
      {
        "label": "#354",
        "url": "https://github.com/abossard/bossylights/issues/354"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/108",
      "https://github.com/abossard/bossylights/issues/127",
      "https://github.com/abossard/bossylights/issues/132",
      "https://github.com/abossard/bossylights/issues/133",
      "https://github.com/abossard/bossylights/issues/354",
      "https://github.com/abossard/bossylights/issues/41"
    ]
  },
  {
    "id": "C02",
    "group": "Fixture metadata and patch",
    "title": "Metadata-derived controls",
    "productStatus": "B metadata/D screens/E",
    "verification": "E",
    "summary": "Metadata-derived controls",
    "labTest": "provide pan/tilt, named wheel ranges and an unknown channel; assert XY, named choices and a named fader respectively, without fixture-specific UI code.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#143",
        "url": "https://github.com/abossard/bossylights/issues/143"
      },
      {
        "label": "#394",
        "url": "https://github.com/abossard/bossylights/issues/394"
      },
      {
        "label": "#396",
        "url": "https://github.com/abossard/bossylights/issues/396"
      },
      {
        "label": "#397",
        "url": "https://github.com/abossard/bossylights/issues/397"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/143",
      "https://github.com/abossard/bossylights/issues/394",
      "https://github.com/abossard/bossylights/issues/396",
      "https://github.com/abossard/bossylights/issues/397"
    ]
  },
  {
    "id": "C03",
    "group": "Fixture metadata and patch",
    "title": "Coarse/fine pairs",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Only certain pairs are joined; ordinary offers and fades treat them as one word.",
    "labTest": "interpolate `0x12ff` to `0x1301`; assert midpoint `0x1300`, even when the fine byte is nonadjacent.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#239",
        "url": "https://github.com/abossard/bossylights/issues/239"
      },
      {
        "label": "#249",
        "url": "https://github.com/abossard/bossylights/issues/249"
      },
      {
        "label": "#250",
        "url": "https://github.com/abossard/bossylights/issues/250"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/239",
      "https://github.com/abossard/bossylights/issues/249",
      "https://github.com/abossard/bossylights/issues/250"
    ]
  },
  {
    "id": "C04",
    "group": "Fixture metadata and patch",
    "title": "Defaults, ranges and guarded channels",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Defaults, ranges and guarded channels",
    "labTest": "use nonzero rest, a reverse dimmer and a discrete shutter range; assert rest is preserved, a fade interpolates, and a jump never traverses an unintended strobe range.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#160",
        "url": "https://github.com/abossard/bossylights/issues/160"
      },
      {
        "label": "#355",
        "url": "https://github.com/abossard/bossylights/issues/355"
      },
      {
        "label": "#357",
        "url": "https://github.com/abossard/bossylights/issues/357"
      },
      {
        "label": "#491",
        "url": "https://github.com/abossard/bossylights/issues/491"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/160",
      "https://github.com/abossard/bossylights/issues/355",
      "https://github.com/abossard/bossylights/issues/357",
      "https://github.com/abossard/bossylights/issues/491"
    ]
  },
  {
    "id": "C05",
    "group": "Fixture metadata and patch",
    "title": "Patch and guided add",
    "productStatus": "B API/D screen/R",
    "verification": "R",
    "summary": "Patch and guided add",
    "labTest": "select fixture, mode and free address; reject an out-of-range placement with the previous patch unchanged. Shared-address policy is contradictory and must not receive a single asserted oracle.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#50",
        "url": "https://github.com/abossard/bossylights/issues/50"
      },
      {
        "label": "#54",
        "url": "https://github.com/abossard/bossylights/issues/54"
      },
      {
        "label": "#135",
        "url": "https://github.com/abossard/bossylights/issues/135"
      },
      {
        "label": "#173",
        "url": "https://github.com/abossard/bossylights/issues/173"
      },
      {
        "label": "#221",
        "url": "https://github.com/abossard/bossylights/issues/221"
      },
      {
        "label": "#279",
        "url": "https://github.com/abossard/bossylights/issues/279"
      },
      {
        "label": "#400",
        "url": "https://github.com/abossard/bossylights/issues/400"
      },
      {
        "label": "#406",
        "url": "https://github.com/abossard/bossylights/issues/406"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/135",
      "https://github.com/abossard/bossylights/issues/173",
      "https://github.com/abossard/bossylights/issues/221",
      "https://github.com/abossard/bossylights/issues/279",
      "https://github.com/abossard/bossylights/issues/400",
      "https://github.com/abossard/bossylights/issues/406",
      "https://github.com/abossard/bossylights/issues/50",
      "https://github.com/abossard/bossylights/issues/54"
    ]
  },
  {
    "id": "C06",
    "group": "Fixture metadata and patch",
    "title": "Ordered fixture groups",
    "productStatus": "B/R",
    "verification": "R",
    "summary": "Ordered fixture groups",
    "labTest": "save and reopen an ordered group and assert \"left to right\" uses that order. Whether editing a group changes an existing effect is contradictory; observe rather than choose.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#56",
        "url": "https://github.com/abossard/bossylights/issues/56"
      },
      {
        "label": "#137",
        "url": "https://github.com/abossard/bossylights/issues/137"
      },
      {
        "label": "#171",
        "url": "https://github.com/abossard/bossylights/issues/171"
      },
      {
        "label": "#237",
        "url": "https://github.com/abossard/bossylights/issues/237"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/137",
      "https://github.com/abossard/bossylights/issues/171",
      "https://github.com/abossard/bossylights/issues/237",
      "https://github.com/abossard/bossylights/issues/56"
    ]
  },
  {
    "id": "C07",
    "group": "Fixture metadata and patch",
    "title": "Pixel panels and wiring",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "Pixel panels and wiring",
    "labTest": "map four 80-pixel RGBW rows and assert row markers at byte offsets 0, 320, 640 and 960, with wiring and colour order preserved.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#138",
        "url": "https://github.com/abossard/bossylights/issues/138"
      },
      {
        "label": "#222",
        "url": "https://github.com/abossard/bossylights/issues/222"
      },
      {
        "label": "#248",
        "url": "https://github.com/abossard/bossylights/issues/248"
      },
      {
        "label": "#283",
        "url": "https://github.com/abossard/bossylights/issues/283"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/138",
      "https://github.com/abossard/bossylights/issues/222",
      "https://github.com/abossard/bossylights/issues/248",
      "https://github.com/abossard/bossylights/issues/283"
    ]
  },
  {
    "id": "C08",
    "group": "Fixture metadata and patch",
    "title": "Cells, shared dimmers and sections",
    "productStatus": "B partial/E",
    "verification": "E",
    "summary": "Cells, shared dimmers and sections",
    "labTest": "lower a headless Spot/Wash fixture and a multi-cell fixture; assert independent section controls and that a shared dimmer is represented once. Unspecified master-to-cell relationships remain unverified.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#392",
        "url": "https://github.com/abossard/bossylights/issues/392"
      },
      {
        "label": "#395",
        "url": "https://github.com/abossard/bossylights/issues/395"
      },
      {
        "label": "#483",
        "url": "https://github.com/abossard/bossylights/issues/483"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/392",
      "https://github.com/abossard/bossylights/issues/395",
      "https://github.com/abossard/bossylights/issues/483"
    ]
  },
  {
    "id": "C09",
    "group": "Fixture metadata and patch",
    "title": "Fixture editing and remapping",
    "productStatus": "D/R",
    "verification": "R",
    "summary": "Fixture editing and remapping",
    "labTest": "edit a synthetic fixture definition and move a referenced fixture; assert its identity and authored references survive. General cross-rig remapping lacks a complete oracle.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#51",
        "url": "https://github.com/abossard/bossylights/issues/51"
      },
      {
        "label": "#67",
        "url": "https://github.com/abossard/bossylights/issues/67"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/51",
      "https://github.com/abossard/bossylights/issues/67"
    ]
  },
  {
    "id": "C10",
    "group": "Fixture metadata and patch",
    "title": "RDM discovery",
    "productStatus": "N/H",
    "verification": "H",
    "summary": "A simulated response cannot prove discovery on a DMX line.",
    "labTest": "discover and patch a compatible fixture through a compatible interface.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#55",
        "url": "https://github.com/abossard/bossylights/issues/55"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/55"
    ]
  },
  {
    "id": "D01",
    "group": "Mixer, holds, Master, Blackout and Identify",
    "title": "Rank",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Rank",
    "labTest": "offer blue Autopilot, green Show and red Manual to one channel; release each higher contribution and assert red -> green -> blue. Same-instant ties are unresolved below.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#72",
        "url": "https://github.com/abossard/bossylights/issues/72"
      },
      {
        "label": "#167",
        "url": "https://github.com/abossard/bossylights/issues/167"
      },
      {
        "label": "#250",
        "url": "https://github.com/abossard/bossylights/issues/250"
      },
      {
        "label": "#359",
        "url": "https://github.com/abossard/bossylights/issues/359"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/167",
      "https://github.com/abossard/bossylights/issues/250",
      "https://github.com/abossard/bossylights/issues/359",
      "https://github.com/abossard/bossylights/issues/72"
    ]
  },
  {
    "id": "D02",
    "group": "Mixer, holds, Master, Blackout and Identify",
    "title": "Latest/highest",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Latest/highest",
    "labTest": "at equal rank, switch a dimmer from latest to highest; on a reverse dimmer with dark 255, assert value 0 is brighter than 128.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#30",
        "url": "https://github.com/abossard/bossylights/issues/30"
      },
      {
        "label": "#251",
        "url": "https://github.com/abossard/bossylights/issues/251"
      },
      {
        "label": "#523",
        "url": "https://github.com/abossard/bossylights/issues/523"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/251",
      "https://github.com/abossard/bossylights/issues/30",
      "https://github.com/abossard/bossylights/issues/523"
    ]
  },
  {
    "id": "D03",
    "group": "Mixer, holds, Master, Blackout and Identify",
    "title": "Pad gesture",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Pad gesture",
    "labTest": "short release before 350 ms latches; release at or after 350 ms ends the flash; cancellation leaves no new latch. Switching an on pad off reveals the lower source.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#231",
        "url": "https://github.com/abossard/bossylights/issues/231"
      },
      {
        "label": "#356",
        "url": "https://github.com/abossard/bossylights/issues/356"
      },
      {
        "label": "#401",
        "url": "https://github.com/abossard/bossylights/issues/401"
      },
      {
        "label": "#416",
        "url": "https://github.com/abossard/bossylights/issues/416"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/231",
      "https://github.com/abossard/bossylights/issues/356",
      "https://github.com/abossard/bossylights/issues/401",
      "https://github.com/abossard/bossylights/issues/416"
    ]
  },
  {
    "id": "D04",
    "group": "Mixer, holds, Master, Blackout and Identify",
    "title": "Hands and ownership",
    "productStatus": "B partial/E",
    "verification": "E",
    "summary": "Hands and ownership",
    "labTest": "a fader remains held after finger-up until Release; a connection-owned flash ends when its connection drops. A newer grab replaces an older one without resurrecting it.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#235",
        "url": "https://github.com/abossard/bossylights/issues/235"
      },
      {
        "label": "#351",
        "url": "https://github.com/abossard/bossylights/issues/351"
      },
      {
        "label": "#416",
        "url": "https://github.com/abossard/bossylights/issues/416"
      },
      {
        "label": "#574",
        "url": "https://github.com/abossard/bossylights/issues/574"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/235",
      "https://github.com/abossard/bossylights/issues/351",
      "https://github.com/abossard/bossylights/issues/416",
      "https://github.com/abossard/bossylights/issues/574"
    ]
  },
  {
    "id": "D05",
    "group": "Mixer, holds, Master, Blackout and Identify",
    "title": "Raw holds",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Raw holds",
    "labTest": "hold a channel at zero over a nonzero look; release it and assert the look returns. A raw fine-byte hold may replace just that byte of a winning pair.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#48",
        "url": "https://github.com/abossard/bossylights/issues/48"
      },
      {
        "label": "#210",
        "url": "https://github.com/abossard/bossylights/issues/210"
      },
      {
        "label": "#277",
        "url": "https://github.com/abossard/bossylights/issues/277"
      },
      {
        "label": "#403",
        "url": "https://github.com/abossard/bossylights/issues/403"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/210",
      "https://github.com/abossard/bossylights/issues/277",
      "https://github.com/abossard/bossylights/issues/403",
      "https://github.com/abossard/bossylights/issues/48"
    ]
  },
  {
    "id": "D06",
    "group": "Mixer, holds, Master, Blackout and Identify",
    "title": "Master",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Followers scale toward their metadata-defined dark value, once.",
    "labTest": "A dimmer at 179 emits 90 under Master 128. A reverse dimmer scales toward 255. Fog and motion remain unchanged.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#251",
        "url": "https://github.com/abossard/bossylights/issues/251"
      },
      {
        "label": "#280",
        "url": "https://github.com/abossard/bossylights/issues/280"
      },
      {
        "label": "#295",
        "url": "https://github.com/abossard/bossylights/issues/295"
      },
      {
        "label": "#298",
        "url": "https://github.com/abossard/bossylights/issues/298"
      },
      {
        "label": "#483",
        "url": "https://github.com/abossard/bossylights/issues/483"
      },
      {
        "label": "#522",
        "url": "https://github.com/abossard/bossylights/issues/522"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/251",
      "https://github.com/abossard/bossylights/issues/280",
      "https://github.com/abossard/bossylights/issues/295",
      "https://github.com/abossard/bossylights/issues/298",
      "https://github.com/abossard/bossylights/issues/483",
      "https://github.com/abossard/bossylights/issues/522"
    ]
  },
  {
    "id": "D07",
    "group": "Mixer, holds, Master, Blackout and Identify",
    "title": "Blackout",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Blackout",
    "labTest": "A and B hold Blackout; A releases and the room stays dark. A latch survives disconnect. Assert only followers reach their dark values and the underlying play continues.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#77",
        "url": "https://github.com/abossard/bossylights/issues/77"
      },
      {
        "label": "#90",
        "url": "https://github.com/abossard/bossylights/issues/90"
      },
      {
        "label": "#204",
        "url": "https://github.com/abossard/bossylights/issues/204"
      },
      {
        "label": "#251",
        "url": "https://github.com/abossard/bossylights/issues/251"
      },
      {
        "label": "#336",
        "url": "https://github.com/abossard/bossylights/issues/336"
      },
      {
        "label": "#401",
        "url": "https://github.com/abossard/bossylights/issues/401"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/204",
      "https://github.com/abossard/bossylights/issues/251",
      "https://github.com/abossard/bossylights/issues/336",
      "https://github.com/abossard/bossylights/issues/401",
      "https://github.com/abossard/bossylights/issues/77",
      "https://github.com/abossard/bossylights/issues/90"
    ]
  },
  {
    "id": "D08",
    "group": "Mixer, holds, Master, Blackout and Identify",
    "title": "Virtual dimmers",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "There is no implicit virtual dimmer.",
    "labTest": "create six configured dimmers, assert their followers scale, and assert a seventh is refused `NoSlot`; reject a modifier cycle.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#251",
        "url": "https://github.com/abossard/bossylights/issues/251"
      },
      {
        "label": "#280",
        "url": "https://github.com/abossard/bossylights/issues/280"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/251",
      "https://github.com/abossard/bossylights/issues/280"
    ]
  },
  {
    "id": "D09",
    "group": "Mixer, holds, Master, Blackout and Identify",
    "title": "Identify",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "Identify",
    "labTest": "identify one fixture over a look and Master zero; only safe brightness/colour channels change, Blackout wins, and ending Identify reveals the current underlying look. A haze-only fixture is refused.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#212",
        "url": "https://github.com/abossard/bossylights/issues/212"
      },
      {
        "label": "#221",
        "url": "https://github.com/abossard/bossylights/issues/221"
      },
      {
        "label": "#254",
        "url": "https://github.com/abossard/bossylights/issues/254"
      },
      {
        "label": "#279",
        "url": "https://github.com/abossard/bossylights/issues/279"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/212",
      "https://github.com/abossard/bossylights/issues/221",
      "https://github.com/abossard/bossylights/issues/254",
      "https://github.com/abossard/bossylights/issues/279"
    ]
  },
  {
    "id": "D10",
    "group": "Mixer, holds, Master, Blackout and Identify",
    "title": "Explain",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "Explain",
    "labTest": "A raw hold covers two offers. Check that the winner, source, and modifiers reproduce the output byte.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#203",
        "url": "https://github.com/abossard/bossylights/issues/203"
      },
      {
        "label": "#252",
        "url": "https://github.com/abossard/bossylights/issues/252"
      },
      {
        "label": "#278",
        "url": "https://github.com/abossard/bossylights/issues/278"
      },
      {
        "label": "#634",
        "url": "https://github.com/abossard/bossylights/issues/634"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/203",
      "https://github.com/abossard/bossylights/issues/252",
      "https://github.com/abossard/bossylights/issues/278",
      "https://github.com/abossard/bossylights/issues/634"
    ]
  },
  {
    "id": "E01",
    "group": "Looks, sequences and effects",
    "title": "Steps and programmer",
    "productStatus": "B engine/D editor/E",
    "verification": "E",
    "summary": "Steps and programmer",
    "labTest": "save a colour-only step; assert it changes colour but offers nothing for position, and distinguish absent, black and zero.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#58",
        "url": "https://github.com/abossard/bossylights/issues/58"
      },
      {
        "label": "#64",
        "url": "https://github.com/abossard/bossylights/issues/64"
      },
      {
        "label": "#166",
        "url": "https://github.com/abossard/bossylights/issues/166"
      },
      {
        "label": "#223",
        "url": "https://github.com/abossard/bossylights/issues/223"
      },
      {
        "label": "#225",
        "url": "https://github.com/abossard/bossylights/issues/225"
      },
      {
        "label": "#238",
        "url": "https://github.com/abossard/bossylights/issues/238"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/166",
      "https://github.com/abossard/bossylights/issues/223",
      "https://github.com/abossard/bossylights/issues/225",
      "https://github.com/abossard/bossylights/issues/238",
      "https://github.com/abossard/bossylights/issues/58",
      "https://github.com/abossard/bossylights/issues/64"
    ]
  },
  {
    "id": "E02",
    "group": "Looks, sequences and effects",
    "title": "Linked palettes",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "A palette is a property-specific step used by reference.",
    "labTest": "change its colour and assert all referencing sequences and Waves update without duplicating the step.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#63",
        "url": "https://github.com/abossard/bossylights/issues/63"
      },
      {
        "label": "#170",
        "url": "https://github.com/abossard/bossylights/issues/170"
      },
      {
        "label": "#171",
        "url": "https://github.com/abossard/bossylights/issues/171"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/170",
      "https://github.com/abossard/bossylights/issues/171",
      "https://github.com/abossard/bossylights/issues/63"
    ]
  },
  {
    "id": "E03",
    "group": "Looks, sequences and effects",
    "title": "Sequences",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Nested items have beat width, transition, speed, repeat and spread.",
    "labTest": "Sample red, then half red and half blue, then blue. Include a gap that reveals the lower source. Reject a reference cycle atomically.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#69",
        "url": "https://github.com/abossard/bossylights/issues/69"
      },
      {
        "label": "#79",
        "url": "https://github.com/abossard/bossylights/issues/79"
      },
      {
        "label": "#170",
        "url": "https://github.com/abossard/bossylights/issues/170"
      },
      {
        "label": "#225",
        "url": "https://github.com/abossard/bossylights/issues/225"
      },
      {
        "label": "#226",
        "url": "https://github.com/abossard/bossylights/issues/226"
      },
      {
        "label": "#575",
        "url": "https://github.com/abossard/bossylights/issues/575"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/170",
      "https://github.com/abossard/bossylights/issues/225",
      "https://github.com/abossard/bossylights/issues/226",
      "https://github.com/abossard/bossylights/issues/575",
      "https://github.com/abossard/bossylights/issues/69",
      "https://github.com/abossard/bossylights/issues/79"
    ]
  },
  {
    "id": "E04",
    "group": "Looks, sequences and effects",
    "title": "Cues and simultaneous items",
    "productStatus": "D/R",
    "verification": "R",
    "summary": "Cues and simultaneous items",
    "labTest": "Go, Go, Back through a supplied cue list and assert the selected contribution; test simultaneous sequence items separately. Tracking cue lists were closed as not needed, not implemented.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#70",
        "url": "https://github.com/abossard/bossylights/issues/70"
      },
      {
        "label": "#71",
        "url": "https://github.com/abossard/bossylights/issues/71"
      },
      {
        "label": "#78",
        "url": "https://github.com/abossard/bossylights/issues/78"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/70",
      "https://github.com/abossard/bossylights/issues/71",
      "https://github.com/abossard/bossylights/issues/78"
    ]
  },
  {
    "id": "E05",
    "group": "Looks, sequences and effects",
    "title": "Look library and connections",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "Look library and connections",
    "labTest": "Put one look in two groups. Delete one group. Assert that the look and the other membership remain. Assert that used-by links follow references.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#64",
        "url": "https://github.com/abossard/bossylights/issues/64"
      },
      {
        "label": "#224",
        "url": "https://github.com/abossard/bossylights/issues/224"
      },
      {
        "label": "#233",
        "url": "https://github.com/abossard/bossylights/issues/233"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/224",
      "https://github.com/abossard/bossylights/issues/233",
      "https://github.com/abossard/bossylights/issues/64"
    ]
  },
  {
    "id": "E06",
    "group": "Looks, sequences and effects",
    "title": "Four effect functions",
    "productStatus": "B math/D integration/E",
    "verification": "E",
    "summary": "Four effect functions",
    "labTest": "the documented 4x2 red/blue Wave at beat 1 produces purple, red, purple, blue per row; assert deterministic Stripes, Plasma and seeded Sparkle tables too.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "effects.md:183-235",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/docs/design/effects.md#L183-L235"
      },
      {
        "label": "#59",
        "url": "https://github.com/abossard/bossylights/issues/59"
      },
      {
        "label": "#60",
        "url": "https://github.com/abossard/bossylights/issues/60"
      },
      {
        "label": "#227",
        "url": "https://github.com/abossard/bossylights/issues/227"
      },
      {
        "label": "#282",
        "url": "https://github.com/abossard/bossylights/issues/282"
      },
      {
        "label": "#284",
        "url": "https://github.com/abossard/bossylights/issues/284"
      },
      {
        "label": "#285",
        "url": "https://github.com/abossard/bossylights/issues/285"
      },
      {
        "label": "#286",
        "url": "https://github.com/abossard/bossylights/issues/286"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/227",
      "https://github.com/abossard/bossylights/issues/282",
      "https://github.com/abossard/bossylights/issues/284",
      "https://github.com/abossard/bossylights/issues/285",
      "https://github.com/abossard/bossylights/issues/286",
      "https://github.com/abossard/bossylights/issues/59",
      "https://github.com/abossard/bossylights/issues/60"
    ]
  },
  {
    "id": "E07",
    "group": "Looks, sequences and effects",
    "title": "Effects through the mixer",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "Effects through the mixer",
    "labTest": "manual white covers one Plasma cell; Release reveals Plasma at its current phase. Sparkle \"Through\" reveals the lower source while \"Black\" offers black.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#284",
        "url": "https://github.com/abossard/bossylights/issues/284"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/284"
    ]
  },
  {
    "id": "E08",
    "group": "Looks, sequences and effects",
    "title": "Matrix lowering",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "Matrix lowering",
    "labTest": "white lowers to RGBW `0,0,0,255`; a shared dimmer is offered once, and duplicate cell channels are refused. Extended emitter sets remain a known gap.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#60",
        "url": "https://github.com/abossard/bossylights/issues/60"
      },
      {
        "label": "#283",
        "url": "https://github.com/abossard/bossylights/issues/283"
      },
      {
        "label": "#393",
        "url": "https://github.com/abossard/bossylights/issues/393"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/283",
      "https://github.com/abossard/bossylights/issues/393",
      "https://github.com/abossard/bossylights/issues/60"
    ]
  },
  {
    "id": "E09",
    "group": "Looks, sequences and effects",
    "title": "Scripts and audio-reactive effects",
    "productStatus": "N/R",
    "verification": "R",
    "summary": "Scripts and audio-reactive effects",
    "labTest": "inject a deliberately simple test script and known band-level events, then assert its offers pass through the same mixer. This is not proof of the unspecified HUE Matrix scripts or plugin API.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#39",
        "url": "https://github.com/abossard/bossylights/issues/39"
      },
      {
        "label": "#62",
        "url": "https://github.com/abossard/bossylights/issues/62"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/39",
      "https://github.com/abossard/bossylights/issues/62"
    ]
  },
  {
    "id": "E10",
    "group": "Looks, sequences and effects",
    "title": "Generated looks",
    "productStatus": "D/R",
    "verification": "R",
    "summary": "Generated looks",
    "labTest": "for the documented one-dimmer case, generate full and 30% looks and assert neither moves haze, strobe or motion. General generation rules remain unspecified.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#68",
        "url": "https://github.com/abossard/bossylights/issues/68"
      },
      {
        "label": "#91",
        "url": "https://github.com/abossard/bossylights/issues/91"
      },
      {
        "label": "#508",
        "url": "https://github.com/abossard/bossylights/issues/508"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/508",
      "https://github.com/abossard/bossylights/issues/68",
      "https://github.com/abossard/bossylights/issues/91"
    ]
  },
  {
    "id": "E11",
    "group": "Looks, sequences and effects",
    "title": "Laser shapes and frames",
    "productStatus": "D/R",
    "verification": "R",
    "summary": "Laser shapes and frames",
    "labTest": "Send a point frame through the simulated source. Check point order, colour, and transforms. Rendering and safety still need a real system.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#57",
        "url": "https://github.com/abossard/bossylights/issues/57"
      },
      {
        "label": "#75",
        "url": "https://github.com/abossard/bossylights/issues/75"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/57",
      "https://github.com/abossard/bossylights/issues/75"
    ]
  },
  {
    "id": "F01",
    "group": "Routes, output packets and failures",
    "title": "Routes",
    "productStatus": "B internally/D public API/E",
    "verification": "E",
    "summary": "Routes",
    "labTest": "gather ordered spans including interior zeroes; assert the joined stream and reject a route that strands a patched byte. Shared-output rules remain contradictory.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#117",
        "url": "https://github.com/abossard/bossylights/issues/117"
      },
      {
        "label": "#155",
        "url": "https://github.com/abossard/bossylights/issues/155"
      },
      {
        "label": "#248",
        "url": "https://github.com/abossard/bossylights/issues/248"
      },
      {
        "label": "#253",
        "url": "https://github.com/abossard/bossylights/issues/253"
      },
      {
        "label": "#582",
        "url": "https://github.com/abossard/bossylights/issues/582"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/117",
      "https://github.com/abossard/bossylights/issues/155",
      "https://github.com/abossard/bossylights/issues/248",
      "https://github.com/abossard/bossylights/issues/253",
      "https://github.com/abossard/bossylights/issues/582"
    ]
  },
  {
    "id": "F02",
    "group": "Routes, output packets and failures",
    "title": "DDP bytes",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "DDP bytes",
    "labTest": "Encode RGB and RGBW packets with offsets and lengths in big-endian form. Split at 1,440 bytes. Set PUSH only on the last chunk. Keep zero pixels.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#44",
        "url": "https://github.com/abossard/bossylights/issues/44"
      },
      {
        "label": "#105",
        "url": "https://github.com/abossard/bossylights/issues/105"
      },
      {
        "label": "#248",
        "url": "https://github.com/abossard/bossylights/issues/248"
      },
      {
        "label": "#288",
        "url": "https://github.com/abossard/bossylights/issues/288"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/105",
      "https://github.com/abossard/bossylights/issues/248",
      "https://github.com/abossard/bossylights/issues/288",
      "https://github.com/abossard/bossylights/issues/44"
    ]
  },
  {
    "id": "F03",
    "group": "Routes, output packets and failures",
    "title": "USB Pro packet bytes",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "USB Pro bytes",
    "labTest": "encode label 6 as `7e 06 01 02 00`, 512 slots, `e7`; parse replies by length even when data contains `7e`.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#42",
        "url": "https://github.com/abossard/bossylights/issues/42"
      },
      {
        "label": "#106",
        "url": "https://github.com/abossard/bossylights/issues/106"
      },
      {
        "label": "#293",
        "url": "https://github.com/abossard/bossylights/issues/293"
      },
      {
        "label": "#353",
        "url": "https://github.com/abossard/bossylights/issues/353"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/106",
      "https://github.com/abossard/bossylights/issues/293",
      "https://github.com/abossard/bossylights/issues/353",
      "https://github.com/abossard/bossylights/issues/42"
    ]
  },
  {
    "id": "F04",
    "group": "Routes, output packets and failures",
    "title": "Art-Net bytes and discovery model",
    "productStatus": "B crate/E",
    "verification": "E",
    "summary": "Art-Net bytes and discovery model",
    "labTest": "decode ArtDmx header, 15-bit address, even length and sequence; simulate node appearance and expiry. Real subscription behavior needs network proof.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "outputs-artnet.md:31-43",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/docs/design/outputs-artnet.md#L31-L43"
      },
      {
        "label": "#43",
        "url": "https://github.com/abossard/bossylights/issues/43"
      },
      {
        "label": "#289",
        "url": "https://github.com/abossard/bossylights/issues/289"
      },
      {
        "label": "#291",
        "url": "https://github.com/abossard/bossylights/issues/291"
      },
      {
        "label": "#539",
        "url": "https://github.com/abossard/bossylights/issues/539"
      },
      {
        "label": "#545",
        "url": "https://github.com/abossard/bossylights/issues/545"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/289",
      "https://github.com/abossard/bossylights/issues/291",
      "https://github.com/abossard/bossylights/issues/43",
      "https://github.com/abossard/bossylights/issues/539",
      "https://github.com/abossard/bossylights/issues/545"
    ]
  },
  {
    "id": "F05",
    "group": "Routes, output packets and failures",
    "title": "sACN bytes and stream termination",
    "productStatus": "B crate/E",
    "verification": "E",
    "summary": "sACN bytes and stream termination",
    "labTest": "decode CID, universe, sequence, priority and start code; assert sorted discovery pages and three termination rounds for a removed universe. Do not assert disputed keepalive/discovery policy as settled.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "outputs-sacn.md:20-58",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/docs/design/outputs-sacn.md#L20-L58"
      },
      {
        "label": "#290",
        "url": "https://github.com/abossard/bossylights/issues/290"
      },
      {
        "label": "#292",
        "url": "https://github.com/abossard/bossylights/issues/292"
      },
      {
        "label": "#536",
        "url": "https://github.com/abossard/bossylights/issues/536"
      },
      {
        "label": "#546",
        "url": "https://github.com/abossard/bossylights/issues/546"
      },
      {
        "label": "#547",
        "url": "https://github.com/abossard/bossylights/issues/547"
      },
      {
        "label": "#548",
        "url": "https://github.com/abossard/bossylights/issues/548"
      },
      {
        "label": "#549",
        "url": "https://github.com/abossard/bossylights/issues/549"
      },
      {
        "label": "#586",
        "url": "https://github.com/abossard/bossylights/issues/586"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/290",
      "https://github.com/abossard/bossylights/issues/292",
      "https://github.com/abossard/bossylights/issues/536",
      "https://github.com/abossard/bossylights/issues/546",
      "https://github.com/abossard/bossylights/issues/547",
      "https://github.com/abossard/bossylights/issues/548",
      "https://github.com/abossard/bossylights/issues/549",
      "https://github.com/abossard/bossylights/issues/586"
    ]
  },
  {
    "id": "F06",
    "group": "Routes, output packets and failures",
    "title": "IDN point-packet bytes",
    "productStatus": "B crate/E",
    "verification": "E",
    "summary": "IDN point packets",
    "labTest": "encode supplied X/Y words and RGB points, assert signed coordinate conversion, first-point blanking and close messages. Packet correctness is not laser safety.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "outputs-idn.md:115-147",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/docs/design/outputs-idn.md#L115-L147"
      },
      {
        "label": "#294",
        "url": "https://github.com/abossard/bossylights/issues/294"
      },
      {
        "label": "#341",
        "url": "https://github.com/abossard/bossylights/issues/341"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/294",
      "https://github.com/abossard/bossylights/issues/341"
    ]
  },
  {
    "id": "F07",
    "group": "Routes, output packets and failures",
    "title": "Output cutover",
    "productStatus": "B/E",
    "verification": "E",
    "summary": "Output cutover",
    "labTest": "enumerate prepare, failed open, publish, switch, return and stop; assert old results counted once, no new run visible before acceptance, and no send after Stop.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#113",
        "url": "https://github.com/abossard/bossylights/issues/113"
      },
      {
        "label": "#248",
        "url": "https://github.com/abossard/bossylights/issues/248"
      },
      {
        "label": "#257",
        "url": "https://github.com/abossard/bossylights/issues/257"
      },
      {
        "label": "#526",
        "url": "https://github.com/abossard/bossylights/issues/526"
      },
      {
        "label": "#572",
        "url": "https://github.com/abossard/bossylights/issues/572"
      },
      {
        "label": "#580",
        "url": "https://github.com/abossard/bossylights/issues/580"
      },
      {
        "label": "#583",
        "url": "https://github.com/abossard/bossylights/issues/583"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/113",
      "https://github.com/abossard/bossylights/issues/248",
      "https://github.com/abossard/bossylights/issues/257",
      "https://github.com/abossard/bossylights/issues/526",
      "https://github.com/abossard/bossylights/issues/572",
      "https://github.com/abossard/bossylights/issues/580",
      "https://github.com/abossard/bossylights/issues/583"
    ]
  },
  {
    "id": "F08",
    "group": "Routes, output packets and failures",
    "title": "Health and recovery",
    "productStatus": "B with open defects/R",
    "verification": "R",
    "summary": "Health and recovery",
    "labTest": "inject loss, busy and recovery outcomes; assert state, counters and one loss/recovery event. A simulated clock cannot establish actual press-to-light time.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#193",
        "url": "https://github.com/abossard/bossylights/issues/193"
      },
      {
        "label": "#195",
        "url": "https://github.com/abossard/bossylights/issues/195"
      },
      {
        "label": "#196",
        "url": "https://github.com/abossard/bossylights/issues/196"
      },
      {
        "label": "#197",
        "url": "https://github.com/abossard/bossylights/issues/197"
      },
      {
        "label": "#515",
        "url": "https://github.com/abossard/bossylights/issues/515"
      },
      {
        "label": "#525",
        "url": "https://github.com/abossard/bossylights/issues/525"
      },
      {
        "label": "#529",
        "url": "https://github.com/abossard/bossylights/issues/529"
      },
      {
        "label": "#534",
        "url": "https://github.com/abossard/bossylights/issues/534"
      },
      {
        "label": "#535",
        "url": "https://github.com/abossard/bossylights/issues/535"
      },
      {
        "label": "#540",
        "url": "https://github.com/abossard/bossylights/issues/540"
      },
      {
        "label": "#635",
        "url": "https://github.com/abossard/bossylights/issues/635"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/193",
      "https://github.com/abossard/bossylights/issues/195",
      "https://github.com/abossard/bossylights/issues/196",
      "https://github.com/abossard/bossylights/issues/197",
      "https://github.com/abossard/bossylights/issues/515",
      "https://github.com/abossard/bossylights/issues/525",
      "https://github.com/abossard/bossylights/issues/529",
      "https://github.com/abossard/bossylights/issues/534",
      "https://github.com/abossard/bossylights/issues/535",
      "https://github.com/abossard/bossylights/issues/540",
      "https://github.com/abossard/bossylights/issues/635"
    ]
  },
  {
    "id": "F09",
    "group": "Routes, output packets and failures",
    "title": "Physical USB DMX",
    "productStatus": "B/H",
    "verification": "H",
    "summary": "A byte encoder cannot prove adapter identity, serial timing or reconnect.",
    "labTest": "identify the actual adapter, capture its DMX output, unplug/replug and verify it returns to the same adapter.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#114",
        "url": "https://github.com/abossard/bossylights/issues/114"
      },
      {
        "label": "#115",
        "url": "https://github.com/abossard/bossylights/issues/115"
      },
      {
        "label": "#281",
        "url": "https://github.com/abossard/bossylights/issues/281"
      },
      {
        "label": "#348",
        "url": "https://github.com/abossard/bossylights/issues/348"
      },
      {
        "label": "#514",
        "url": "https://github.com/abossard/bossylights/issues/514"
      },
      {
        "label": "#551",
        "url": "https://github.com/abossard/bossylights/issues/551"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/114",
      "https://github.com/abossard/bossylights/issues/115",
      "https://github.com/abossard/bossylights/issues/281",
      "https://github.com/abossard/bossylights/issues/348",
      "https://github.com/abossard/bossylights/issues/514",
      "https://github.com/abossard/bossylights/issues/551"
    ]
  },
  {
    "id": "F10",
    "group": "Routes, output packets and failures",
    "title": "Physical/network receivers",
    "productStatus": "B partial/H",
    "verification": "H",
    "summary": "Browser packets cannot prove WLED presentation or network discovery.",
    "labTest": "Beside real WLED, Art-Net, and sACN receivers, capture traffic. Include loss and recovery.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#43",
        "url": "https://github.com/abossard/bossylights/issues/43"
      },
      {
        "label": "#44",
        "url": "https://github.com/abossard/bossylights/issues/44"
      },
      {
        "label": "#211",
        "url": "https://github.com/abossard/bossylights/issues/211"
      },
      {
        "label": "#281",
        "url": "https://github.com/abossard/bossylights/issues/281"
      },
      {
        "label": "#660",
        "url": "https://github.com/abossard/bossylights/issues/660"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/211",
      "https://github.com/abossard/bossylights/issues/281",
      "https://github.com/abossard/bossylights/issues/43",
      "https://github.com/abossard/bossylights/issues/44",
      "https://github.com/abossard/bossylights/issues/660"
    ]
  },
  {
    "id": "F11",
    "group": "Routes, output packets and failures",
    "title": "Physical laser safety",
    "productStatus": "N/H",
    "verification": "H",
    "summary": "A lab cannot certify blanking, interlocks or audience safety.",
    "labTest": "A qualified operator must test disarm, loss, re-arm, and emergency stop on a controlled rig.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#21",
        "url": "https://github.com/abossard/bossylights/issues/21"
      },
      {
        "label": "#36",
        "url": "https://github.com/abossard/bossylights/issues/36"
      },
      {
        "label": "#49",
        "url": "https://github.com/abossard/bossylights/issues/49"
      },
      {
        "label": "#185",
        "url": "https://github.com/abossard/bossylights/issues/185"
      },
      {
        "label": "#186",
        "url": "https://github.com/abossard/bossylights/issues/186"
      },
      {
        "label": "#187",
        "url": "https://github.com/abossard/bossylights/issues/187"
      },
      {
        "label": "#341",
        "url": "https://github.com/abossard/bossylights/issues/341"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/185",
      "https://github.com/abossard/bossylights/issues/186",
      "https://github.com/abossard/bossylights/issues/187",
      "https://github.com/abossard/bossylights/issues/21",
      "https://github.com/abossard/bossylights/issues/341",
      "https://github.com/abossard/bossylights/issues/36",
      "https://github.com/abossard/bossylights/issues/49"
    ]
  },
  {
    "id": "G01",
    "group": "Show files, undo and trace",
    "title": "Show representation",
    "productStatus": "B current shape/E",
    "verification": "E",
    "summary": "Show representation",
    "labTest": "serialize outputs, pinned fixture modes, groups, looks and rules; reopen without the fixture library and assert equivalent project data. The proposed future shape is not the current file shape.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#139",
        "url": "https://github.com/abossard/bossylights/issues/139"
      },
      {
        "label": "#199",
        "url": "https://github.com/abossard/bossylights/issues/199"
      },
      {
        "label": "#253",
        "url": "https://github.com/abossard/bossylights/issues/253"
      },
      {
        "label": "#454",
        "url": "https://github.com/abossard/bossylights/issues/454"
      },
      {
        "label": "#507",
        "url": "https://github.com/abossard/bossylights/issues/507"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/139",
      "https://github.com/abossard/bossylights/issues/199",
      "https://github.com/abossard/bossylights/issues/253",
      "https://github.com/abossard/bossylights/issues/454",
      "https://github.com/abossard/bossylights/issues/507"
    ]
  },
  {
    "id": "G02",
    "group": "Show files, undo and trace",
    "title": "Save/open recovery",
    "productStatus": "B partial/R",
    "verification": "R",
    "summary": "Save/open recovery",
    "labTest": "inject broken data, a refused output and a failed save; assert the previous show remains intact, a reason is visible and retry/Save as can recover. Browser storage cannot prove filesystem sync.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#152",
        "url": "https://github.com/abossard/bossylights/issues/152"
      },
      {
        "label": "#205",
        "url": "https://github.com/abossard/bossylights/issues/205"
      },
      {
        "label": "#276",
        "url": "https://github.com/abossard/bossylights/issues/276"
      },
      {
        "label": "#354",
        "url": "https://github.com/abossard/bossylights/issues/354"
      },
      {
        "label": "#399",
        "url": "https://github.com/abossard/bossylights/issues/399"
      },
      {
        "label": "#579",
        "url": "https://github.com/abossard/bossylights/issues/579"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/152",
      "https://github.com/abossard/bossylights/issues/205",
      "https://github.com/abossard/bossylights/issues/276",
      "https://github.com/abossard/bossylights/issues/354",
      "https://github.com/abossard/bossylights/issues/399",
      "https://github.com/abossard/bossylights/issues/579"
    ]
  },
  {
    "id": "G03",
    "group": "Show files, undo and trace",
    "title": "Project undo/redo",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "Project undo/redo",
    "labTest": "rename a fixture, Undo and Redo; assert the project revisions change while a pad press is not placed in project history. Refused undo remains in history.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#40",
        "url": "https://github.com/abossard/bossylights/issues/40"
      },
      {
        "label": "#206",
        "url": "https://github.com/abossard/bossylights/issues/206"
      },
      {
        "label": "#253",
        "url": "https://github.com/abossard/bossylights/issues/253"
      },
      {
        "label": "#275",
        "url": "https://github.com/abossard/bossylights/issues/275"
      },
      {
        "label": "#406",
        "url": "https://github.com/abossard/bossylights/issues/406"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/206",
      "https://github.com/abossard/bossylights/issues/253",
      "https://github.com/abossard/bossylights/issues/275",
      "https://github.com/abossard/bossylights/issues/40",
      "https://github.com/abossard/bossylights/issues/406"
    ]
  },
  {
    "id": "G04",
    "group": "Show files, undo and trace",
    "title": "First start and resume",
    "productStatus": "B locator/D resume/R",
    "verification": "R",
    "summary": "First start and resume",
    "labTest": "Reopen saved project data. Check fixture, look, and output references. Do not assume a policy for restarting performance.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#31",
        "url": "https://github.com/abossard/bossylights/issues/31"
      },
      {
        "label": "#76",
        "url": "https://github.com/abossard/bossylights/issues/76"
      },
      {
        "label": "#202",
        "url": "https://github.com/abossard/bossylights/issues/202"
      },
      {
        "label": "#275",
        "url": "https://github.com/abossard/bossylights/issues/275"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/202",
      "https://github.com/abossard/bossylights/issues/275",
      "https://github.com/abossard/bossylights/issues/31",
      "https://github.com/abossard/bossylights/issues/76"
    ]
  },
  {
    "id": "G05",
    "group": "Show files, undo and trace",
    "title": "Diagnostics and trace",
    "productStatus": "Built client trace; designed frame trace; Reduced",
    "verification": "R",
    "summary": "Diagnostics and trace",
    "labTest": "record ordered simulated press, Blackout and output-loss events; assert trace order and a dropped-entry counter. The current client trace explicitly cannot see mixer bytes.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#38",
        "url": "https://github.com/abossard/bossylights/issues/38"
      },
      {
        "label": "#503",
        "url": "https://github.com/abossard/bossylights/issues/503"
      },
      {
        "label": "#505",
        "url": "https://github.com/abossard/bossylights/issues/505"
      },
      {
        "label": "#506",
        "url": "https://github.com/abossard/bossylights/issues/506"
      },
      {
        "label": "#510",
        "url": "https://github.com/abossard/bossylights/issues/510"
      },
      {
        "label": "e2e/trace.spec.ts:60-92",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/e2e/trace.spec.ts#L60-L92"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/38",
      "https://github.com/abossard/bossylights/issues/503",
      "https://github.com/abossard/bossylights/issues/505",
      "https://github.com/abossard/bossylights/issues/506",
      "https://github.com/abossard/bossylights/issues/510"
    ]
  },
  {
    "id": "G06",
    "group": "Show files, undo and trace",
    "title": "Native file dialogs and durability",
    "productStatus": "B partial/H",
    "verification": "H",
    "summary": "Browser mocks cannot prove native picker permissions or atomic durable writes.",
    "labTest": "use the desktop picker, induce an actual write failure and reopen the saved show.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#236",
        "url": "https://github.com/abossard/bossylights/issues/236"
      },
      {
        "label": "#276",
        "url": "https://github.com/abossard/bossylights/issues/276"
      },
      {
        "label": "#399",
        "url": "https://github.com/abossard/bossylights/issues/399"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/236",
      "https://github.com/abossard/bossylights/issues/276",
      "https://github.com/abossard/bossylights/issues/399"
    ]
  },
  {
    "id": "H01",
    "group": "Console, controllers, agents and accessibility",
    "title": "Console layout",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "Console layout",
    "labTest": "add, move and resize widgets on pages; assert one edit and Undo restores the layout. Editing cannot fire a pad.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#74",
        "url": "https://github.com/abossard/bossylights/issues/74"
      },
      {
        "label": "#81",
        "url": "https://github.com/abossard/bossylights/issues/81"
      },
      {
        "label": "#91",
        "url": "https://github.com/abossard/bossylights/issues/91"
      },
      {
        "label": "#93",
        "url": "https://github.com/abossard/bossylights/issues/93"
      },
      {
        "label": "#228",
        "url": "https://github.com/abossard/bossylights/issues/228"
      },
      {
        "label": "#232",
        "url": "https://github.com/abossard/bossylights/issues/232"
      },
      {
        "label": "#234",
        "url": "https://github.com/abossard/bossylights/issues/234"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/228",
      "https://github.com/abossard/bossylights/issues/232",
      "https://github.com/abossard/bossylights/issues/234",
      "https://github.com/abossard/bossylights/issues/74",
      "https://github.com/abossard/bossylights/issues/81",
      "https://github.com/abossard/bossylights/issues/91",
      "https://github.com/abossard/bossylights/issues/93"
    ]
  },
  {
    "id": "H02",
    "group": "Console, controllers, agents and accessibility",
    "title": "Widgets and gestures",
    "productStatus": "B kit/D full surface/E",
    "verification": "E",
    "summary": "Widgets and gestures",
    "labTest": "pad, fader and XY operate their targets; a fader tap does not jump, a drag sends distance-based changes, and cancellation retains the last sent value.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#79",
        "url": "https://github.com/abossard/bossylights/issues/79"
      },
      {
        "label": "#80",
        "url": "https://github.com/abossard/bossylights/issues/80"
      },
      {
        "label": "#229",
        "url": "https://github.com/abossard/bossylights/issues/229"
      },
      {
        "label": "#231",
        "url": "https://github.com/abossard/bossylights/issues/231"
      },
      {
        "label": "#435",
        "url": "https://github.com/abossard/bossylights/issues/435"
      },
      {
        "label": "#475",
        "url": "https://github.com/abossard/bossylights/issues/475"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/229",
      "https://github.com/abossard/bossylights/issues/231",
      "https://github.com/abossard/bossylights/issues/435",
      "https://github.com/abossard/bossylights/issues/475",
      "https://github.com/abossard/bossylights/issues/79",
      "https://github.com/abossard/bossylights/issues/80"
    ]
  },
  {
    "id": "H03",
    "group": "Console, controllers, agents and accessibility",
    "title": "Shared visible state",
    "productStatus": "B partial/E",
    "verification": "E",
    "summary": "Shared visible state",
    "labTest": "two views subscribe to one model; a pad press updates both and the Running/Now view without shifting the reserved hold-notice line.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#17",
        "url": "https://github.com/abossard/bossylights/issues/17"
      },
      {
        "label": "#97",
        "url": "https://github.com/abossard/bossylights/issues/97"
      },
      {
        "label": "#194",
        "url": "https://github.com/abossard/bossylights/issues/194"
      },
      {
        "label": "#207",
        "url": "https://github.com/abossard/bossylights/issues/207"
      },
      {
        "label": "#230",
        "url": "https://github.com/abossard/bossylights/issues/230"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/17",
      "https://github.com/abossard/bossylights/issues/194",
      "https://github.com/abossard/bossylights/issues/207",
      "https://github.com/abossard/bossylights/issues/230",
      "https://github.com/abossard/bossylights/issues/97"
    ]
  },
  {
    "id": "H04",
    "group": "Console, controllers, agents and accessibility",
    "title": "Learn",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "Learn",
    "labTest": "Enter Learn. Select a strobe pad. Inject a mapping event. No stage command may fire. Cancel must leave no mapping.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#33",
        "url": "https://github.com/abossard/bossylights/issues/33"
      },
      {
        "label": "#209",
        "url": "https://github.com/abossard/bossylights/issues/209"
      },
      {
        "label": "#215",
        "url": "https://github.com/abossard/bossylights/issues/215"
      },
      {
        "label": "#405",
        "url": "https://github.com/abossard/bossylights/issues/405"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/209",
      "https://github.com/abossard/bossylights/issues/215",
      "https://github.com/abossard/bossylights/issues/33",
      "https://github.com/abossard/bossylights/issues/405"
    ]
  },
  {
    "id": "H05",
    "group": "Console, controllers, agents and accessibility",
    "title": "Controller pages and LED feedback",
    "productStatus": "D/R",
    "verification": "R",
    "summary": "Controller pages and LED feedback",
    "labTest": "inject a profile and change pages; assert unmapped pads go dark, departing flashes release and global pads remain. Physical colour and timing require a device.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#82",
        "url": "https://github.com/abossard/bossylights/issues/82"
      },
      {
        "label": "#92",
        "url": "https://github.com/abossard/bossylights/issues/92"
      },
      {
        "label": "#214",
        "url": "https://github.com/abossard/bossylights/issues/214"
      },
      {
        "label": "#386",
        "url": "https://github.com/abossard/bossylights/issues/386"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/214",
      "https://github.com/abossard/bossylights/issues/386",
      "https://github.com/abossard/bossylights/issues/82",
      "https://github.com/abossard/bossylights/issues/92"
    ]
  },
  {
    "id": "H06",
    "group": "Console, controllers, agents and accessibility",
    "title": "Fader pickup",
    "productStatus": "Proposed/R",
    "verification": "R",
    "summary": "Fader pickup",
    "labTest": "with target 80% and physical position 10%, move to 50% without changing output, then cross 80% and assert control is caught. The exact product profile remains unapproved.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#404",
        "url": "https://github.com/abossard/bossylights/issues/404"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/404"
    ]
  },
  {
    "id": "H07",
    "group": "Console, controllers, agents and accessibility",
    "title": "Physical MIDI, OSC and HID",
    "productStatus": "N/H",
    "verification": "H",
    "summary": "Synthetic messages do not prove port selection, device LEDs or protocol interoperability.",
    "labTest": "use the named controller and an independent OSC peer; verify input, feedback and reconnect.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#33",
        "url": "https://github.com/abossard/bossylights/issues/33"
      },
      {
        "label": "#34",
        "url": "https://github.com/abossard/bossylights/issues/34"
      },
      {
        "label": "#46",
        "url": "https://github.com/abossard/bossylights/issues/46"
      },
      {
        "label": "#218",
        "url": "https://github.com/abossard/bossylights/issues/218"
      },
      {
        "label": "#511",
        "url": "https://github.com/abossard/bossylights/issues/511"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/218",
      "https://github.com/abossard/bossylights/issues/33",
      "https://github.com/abossard/bossylights/issues/34",
      "https://github.com/abossard/bossylights/issues/46",
      "https://github.com/abossard/bossylights/issues/511"
    ]
  },
  {
    "id": "H08",
    "group": "Console, controllers, agents and accessibility",
    "title": "Agent commands",
    "productStatus": "D/R",
    "verification": "R",
    "summary": "Agent command path",
    "labTest": "inject an agent-authored command and the equivalent UI command; assert both enter the same admission and mixer path. This is not an MCP interoperability test.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#26",
        "url": "https://github.com/abossard/bossylights/issues/26"
      },
      {
        "label": "#37",
        "url": "https://github.com/abossard/bossylights/issues/37"
      },
      {
        "label": "#38",
        "url": "https://github.com/abossard/bossylights/issues/38"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/26",
      "https://github.com/abossard/bossylights/issues/37",
      "https://github.com/abossard/bossylights/issues/38"
    ]
  },
  {
    "id": "H09",
    "group": "Console, controllers, agents and accessibility",
    "title": "Accessible, stable controls",
    "productStatus": "B kit/D screens/E",
    "verification": "E",
    "summary": "Accessible, stable controls",
    "labTest": "keyboard-focus each control, assert accessible name/state and disabled reason, 44 px live targets, and no layout shift on a state change.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#18",
        "url": "https://github.com/abossard/bossylights/issues/18"
      },
      {
        "label": "#19",
        "url": "https://github.com/abossard/bossylights/issues/19"
      },
      {
        "label": "#20",
        "url": "https://github.com/abossard/bossylights/issues/20"
      },
      {
        "label": "#102",
        "url": "https://github.com/abossard/bossylights/issues/102"
      },
      {
        "label": "#374",
        "url": "https://github.com/abossard/bossylights/issues/374"
      },
      {
        "label": "#402",
        "url": "https://github.com/abossard/bossylights/issues/402"
      },
      {
        "label": "#426",
        "url": "https://github.com/abossard/bossylights/issues/426"
      },
      {
        "label": "#432",
        "url": "https://github.com/abossard/bossylights/issues/432"
      },
      {
        "label": "#437",
        "url": "https://github.com/abossard/bossylights/issues/437"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/102",
      "https://github.com/abossard/bossylights/issues/18",
      "https://github.com/abossard/bossylights/issues/19",
      "https://github.com/abossard/bossylights/issues/20",
      "https://github.com/abossard/bossylights/issues/374",
      "https://github.com/abossard/bossylights/issues/402",
      "https://github.com/abossard/bossylights/issues/426",
      "https://github.com/abossard/bossylights/issues/432",
      "https://github.com/abossard/bossylights/issues/437"
    ]
  },
  {
    "id": "H10",
    "group": "Console, controllers, agents and accessibility",
    "title": "LIVE and Lock",
    "productStatus": "D/E",
    "verification": "E",
    "summary": "LIVE and Lock",
    "labTest": "LIVE off leaves lights responsive; LIVE on activates the enabled DJ, recording, autopilot and Lock indicators independently. Do not assume a resolution for the disputed Lock scope.",
    "limitation": "A deterministic browser test. It does not prove physical I/O, OS timing, or external services.",
    "sourceLinks": [
      {
        "label": "#65",
        "url": "https://github.com/abossard/bossylights/issues/65"
      },
      {
        "label": "#84",
        "url": "https://github.com/abossard/bossylights/issues/84"
      },
      {
        "label": "#90",
        "url": "https://github.com/abossard/bossylights/issues/90"
      },
      {
        "label": "#204",
        "url": "https://github.com/abossard/bossylights/issues/204"
      },
      {
        "label": "#213",
        "url": "https://github.com/abossard/bossylights/issues/213"
      },
      {
        "label": "#406",
        "url": "https://github.com/abossard/bossylights/issues/406"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/204",
      "https://github.com/abossard/bossylights/issues/213",
      "https://github.com/abossard/bossylights/issues/406",
      "https://github.com/abossard/bossylights/issues/65",
      "https://github.com/abossard/bossylights/issues/84",
      "https://github.com/abossard/bossylights/issues/90"
    ]
  },
  {
    "id": "H11",
    "group": "Console, controllers, agents and accessibility",
    "title": "First-use flow",
    "productStatus": "D/R",
    "verification": "R",
    "summary": "First-use flow",
    "labTest": "load a synthetic example rig with nothing playing; press a documented look and assert the first eligible simulated output changes. No current 60-second deadline should be inferred.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#76",
        "url": "https://github.com/abossard/bossylights/issues/76"
      },
      {
        "label": "#89",
        "url": "https://github.com/abossard/bossylights/issues/89"
      },
      {
        "label": "#201",
        "url": "https://github.com/abossard/bossylights/issues/201"
      },
      {
        "label": "#202",
        "url": "https://github.com/abossard/bossylights/issues/202"
      },
      {
        "label": "#275",
        "url": "https://github.com/abossard/bossylights/issues/275"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/201",
      "https://github.com/abossard/bossylights/issues/202",
      "https://github.com/abossard/bossylights/issues/275",
      "https://github.com/abossard/bossylights/issues/76",
      "https://github.com/abossard/bossylights/issues/89"
    ]
  },
  {
    "id": "H12",
    "group": "Console, controllers, agents and accessibility",
    "title": "Platforms, distribution and licence",
    "productStatus": "Partial/H",
    "verification": "H",
    "summary": "A browser lab cannot establish native platform support, notarization or dependency licence compliance.",
    "labTest": "build and run on the target systems, verify the signed Mac download and audit dependencies.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#15",
        "url": "https://github.com/abossard/bossylights/issues/15"
      },
      {
        "label": "#28",
        "url": "https://github.com/abossard/bossylights/issues/28"
      },
      {
        "label": "#29",
        "url": "https://github.com/abossard/bossylights/issues/29"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/15",
      "https://github.com/abossard/bossylights/issues/28",
      "https://github.com/abossard/bossylights/issues/29"
    ]
  },
  {
    "id": "H13",
    "group": "Console, controllers, agents and accessibility",
    "title": "Rig visualization",
    "productStatus": "B research prototype/R",
    "verification": "R",
    "summary": "Rig visualization",
    "labTest": "feed known bytes to the model and assert the corresponding simulated fixture and pixel states. Rendered optics and haze are approximations, not physical measurements.",
    "limitation": "A reduced browser test. Use an independent external test for the parts named in the scenario.",
    "sourceLinks": [
      {
        "label": "#61",
        "url": "https://github.com/abossard/bossylights/issues/61"
      },
      {
        "label": "#66",
        "url": "https://github.com/abossard/bossylights/issues/66"
      },
      {
        "label": "#387",
        "url": "https://github.com/abossard/bossylights/issues/387"
      },
      {
        "label": "research/rig-viz/README.md:87-94",
        "url": "https://github.com/abossard/bossylights/blob/1a5b456/research/rig-viz/README.md#L87-L94"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/387",
      "https://github.com/abossard/bossylights/issues/61",
      "https://github.com/abossard/bossylights/issues/66"
    ]
  },
  {
    "id": "H14",
    "group": "Console, controllers, agents and accessibility",
    "title": "External MCP client",
    "productStatus": "N/H",
    "verification": "H",
    "summary": "A simulated agent command cannot prove an MCP server.",
    "labTest": "connect an independent MCP client and verify its operations through the product API and output.",
    "limitation": "The browser lab cannot prove this capability. A real device, OS service, network, or external system is required.",
    "sourceLinks": [
      {
        "label": "#37",
        "url": "https://github.com/abossard/bossylights/issues/37"
      }
    ],
    "issueLinks": [
      "https://github.com/abossard/bossylights/issues/37"
    ]
  }
]);
