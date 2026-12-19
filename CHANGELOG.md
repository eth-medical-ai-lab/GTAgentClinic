# Changelog

All notable changes to GTAgentClinic, newest first, in the style of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added

- **Talk on Ward 2 East.** Upstairs, E or a click on Ana (the charge nurse), Theo, or the inpatients in rooms 201, 202, 204 and 205 opens the tablet, as on the ground floor. The nurses know their patients, the night's jobs and the controlled-drug key. The patients know their own illness in everyday words: pneumonia on oxygen, heart failure with daily weights, leg cellulitis on IV cefazolin, and a hip repair with delirium that is worse at night. Sleeping patients wake groggy, and a nurse you talk to pauses her round until you put away the tablet or walk out of earshot. Without an LLM they answer in scripted lines that pick up what you ask and remember what was said. AI agents can talk to them too. It is off the record, like the waiting room: no game time, nothing logged or scored.
- Sit on any chair on both floors: waiting-room and lobby chairs, desk chairs, the staff lounge's café chairs, and the visitor's chair by a patient's bed (now turned toward the patient). E sits you down facing the way the chair faces; E or WASD stands you up.
- Drive the ambulance. A spare set of ambulance keys is hidden somewhere in the hospital. Find them, take them to the parked ambulance's driver's door and press E: W/S to drive and brake, A/D to steer, Shift to floor it, E to park and get out. It goes round the lot and out the driveway onto the street. It drives up over the planting islands' lawns and through the shrubs; walls, cars, signs, lamp posts and tree trunks stop it, and met at an angle it scrapes along them instead of stopping dead. Off the record: nothing is logged or scored.
- Drive the ambulance round the block. A road now runs all the way round the hospital: east along the street, up a side road past the parking garage, along the service road behind the ED, and down a side road past the medical office building back to the street. The side roads are 14 m wide and the service road 22 m, with a dashed centre line, a stop bar before the street, and street lights all the way round that light the road at night. The garage and the campus tower moved back to make room. Get out wherever you stop: you can walk the whole block, down to the river's railing, and the ambulance waits where you left it.
- Lights and siren. While you drive the ambulance, Q switches its warning lights and siren on and off, and Space is the horn; with the siren on, holding Space makes it yelp. The keys stay at the bottom of the screen while you drive, with the siren's state. At night the lights flash red and white over the road round the van.
- Walk over the planting islands outside. On foot you step up onto the lawn and mulch beds between the sidewalk and the parking stalls, and the lawn along the street, and cross them to the public sidewalk. They no longer stop you like a wall. Tree trunks, lamp posts and the hydrant still do. NPCs keep to the paths.

### Changed

- The ambulance feels like a vehicle. E at the driver's door and you walk up to it, pull it open by the handle, step onto the running board with a hand on the wheel, duck into the seat, pull the door shut and turn the key. To get out you push the door open, step down and shut it behind you. You see all of it, from behind and through your own eyes, and the driver stays in view at the wheel, hands turning with it. The cab has seats, a dash with gauges, a steering column and a headliner, and the steering wheel turns as you steer.
- The ambulance sounds like one. Its engine is a big diesel made from real recordings, one cylinder firing at a time, instead of a synthesized tone: the starter cranks, it catches and settles to a clattering idle, and an automatic gearbox takes it through the gears at 750 to 2,900 rpm. The engine roars when you press the pedal and quietens when you coast. From the driver's seat you hear it through the cab, from behind the van in the open. Tires squeal in fast bends and under hard braking, curbs thump, a collision is heard, and a beeper sounds in reverse.
- Potted plants are dracaenas with real leaves on their canes, in a planter topped with pebbles.

### Fixed

- Floor 2: you can walk behind the nurses' station again. The filing cabinet that blocked the way in now stands against the back wall.
- Office chairs: the backrest sits on a spine from the seat instead of floating above it.
- Waiting-room chairs rest on the floor instead of dipping into it, and furniture on Floor 2 stands on the floor instead of slightly in it.
- Floor 2: a patient room's night light no longer shines on the foot of the open door.
- Floor 2: the open stair door is solid, so you walk round it. It waits for you instead of closing on you, and click routes go round it. Shut, it closes against a stop in its frame, so from the stairs below you no longer see the lobby through slits round it.
- Ward 2 East's nurses walk into the rooms through the door on every leg of their rounds, instead of appearing at a bedside. At a bedside they face the patient, and if you stay in their way they walk round you.
- Closing a cupboard door, you first step clear of its swing, then your hand pushes on its edge or outer face and lets go before it shuts, so the door no longer passes through your body, arms or hand. A door swinging shut stops at anyone in its way.
- The over-the-shoulder camera no longer sees through walls, such as into the X-ray room from the stairs or into the waiting room when you back the wheelchair into a wall.

## 0.3.0 – 2026-11-16

The first public release: a 3D embodied hospital environment for AI and human agents, starting with the emergency department. For research purposes only: the cases have not yet been validated by clinical experts.

- **Play** the emergency department in first person, over the shoulder or top-down. Talk with patients, families, nurses and consultants by text or voice, examine, order and read tests in the AgentChart EHR, choose a diagnosis and disposition, and get a debrief with teaching points and references.
- **Maps:** Orientation Day, Night Shift, Mixed Shift and Full Roster, plus single-case practice. 111 playable cases, and a library of 51 cases from open-access sources.
- **Characters** talk through a connection you choose: your Claude Code or Codex login (only after you approve it), the Anthropic or OpenAI API, an OpenAI-compatible server, or offline scripts.
- **AI doctors** play the same shifts in two modes: clinical actions, or embodied, from their own game screen. Your own agents can play over REST or MCP.
- **Solo play:** five save slots, XP, and souvenirs in your locker.
- **Browser demo** at [gtagentclinic.ai/demo](https://gtagentclinic.ai/demo/): a scripted night-shift tour, with no install.
- Runs on macOS, Linux and Windows with Node.js 22.12 or newer. Code and assets under the Apache License 2.0, cases under CC BY 4.0.
