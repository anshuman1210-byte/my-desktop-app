export interface ExerciseGuide {
  setup: string;
  execution: string;
  cue: string;
}

export const EXERCISE_GUIDES: Record<string, ExerciseGuide> = {
  "ex-barbell-bench-press": {
    setup: "Lie flat with eyes under the bar, feet planted, and shoulder blades pinched down into the bench.",
    execution: "Lower the bar with control to your mid-chest (nipple line), pause briefly, then press up and slightly back.",
    cue: "Keep elbows tucked ~45° from your torso—avoid flaring them straight out to 90°.",
  },
  "ex-incline-barbell-bench": {
    setup: "Set the bench to 30°, plant your feet, and retract your shoulder blades before unracking.",
    execution: "Lower the bar to your upper chest just below the collarbone, then press straight up to lockout.",
    cue: "Keep your upper back glued to the pad; avoid arching excessively like a flat bench.",
  },
  "ex-dumbbell-bench-press": {
    setup: "Lie flat with dumbbells stacked over your shoulders and wrists neutral.",
    execution: "Lower dumbbells outside your chest until elbows dip slightly below the bench, then press up in a slight inward arc.",
    cue: "Control the bottom stretch for 1 second without banging the bells together at the top.",
  },
  "ex-incline-dumbbell-press": {
    setup: "Set the bench to 30° and kick dumbbells to shoulder height with palms angled ~45°.",
    execution: "Lower to upper-chest level with elbows slightly tucked, then press up smoothly.",
    cue: "Drive through your upper chest and keep forearms vertical at the bottom.",
  },
  "ex-cable-chest-fly": {
    setup: "Set pulleys above head height, step forward into a staggered stance, and hinge slightly forward.",
    execution: "Sweep handles downward and together in front of your lower chest with a soft bend in the elbows.",
    cue: "Imagine hugging a wide barrel—move from the shoulder joint, not by bending the elbows.",
  },
  "ex-pec-deck-fly": {
    setup: "Adjust seat height so handles align with mid-chest and keep your chest lifted against the pad.",
    execution: "Bring the arms together in front of your chest, squeeze for a beat, and open slowly to a deep stretch.",
    cue: "Keep shoulders depressed away from your ears throughout the entire arc.",
  },
  "ex-chest-dip": {
    setup: "Grip parallel bars, lock out at the top, and lean your torso ~20–30° forward.",
    execution: "Lower until upper arms are at least parallel to the floor, then press back up without shrugging.",
    cue: "A slight forward lean shifts emphasis from triceps onto the lower chest.",
  },
  "ex-push-up": {
    setup: "Hands slightly wider than shoulders, core braced, glutes squeezed, body in a straight head-to-heel line.",
    execution: "Lower your chest toward the floor with elbows at ~45°, then push the floor away to full lockout.",
    cue: "Do not let your hips sag or pike—move your torso and legs as one rigid plank.",
  },
  "ex-machine-chest-press": {
    setup: "Set the seat so handles sit at mid-chest level and plant your back firmly into the pad.",
    execution: "Press forward smoothly until arms are nearly straight, then return with a controlled 2–3 second eccentric.",
    cue: "Keep your shoulder blades pinned back so your chest—not front delts—leads the press.",
  },

  "ex-overhead-press-barbell": {
    setup: "Grip just outside shoulder width, rest bar on front delts, squeeze glutes and brace your abs.",
    execution: "Tuck your chin slightly as you press straight overhead, then push your head through at lockout.",
    cue: "Avoid leaning back into a standing incline press—keep ribs stacked over hips.",
  },
  "ex-seated-db-shoulder-press": {
    setup: "Set the bench one notch below vertical (75–85°) and hold dumbbells at ear height.",
    execution: "Press smoothly overhead until biceps align near ears, then lower with control.",
    cue: "Angle elbows ~30° forward in the scapular plane to keep shoulders comfortable.",
  },
  "ex-arnold-press": {
    setup: "Sit upright holding dumbbells in front of your shoulders with palms facing you.",
    execution: "As you press up, smoothly rotate your palms outward until they face forward at lockout; reverse on the way down.",
    cue: "Keep the rotation fluid and controlled—don't rush the transition at the bottom.",
  },
  "ex-db-lateral-raise": {
    setup: "Stand tall with dumbbells at your sides and a slight soft bend in your elbows.",
    execution: "Raise arms out to the sides in a slight forward angle (~20°) until hands reach shoulder height.",
    cue: "Lead with your elbows rather than your wrists and avoid swinging your torso.",
  },
  "ex-cable-lateral-raise": {
    setup: "Set pulley to wrist height, stand sideways to the stack, and hold the handle with your outside hand.",
    execution: "Sweep your arm out to shoulder height with a soft elbow bend, then lower slowly against cable tension.",
    cue: "Cable tension peaks at the bottom stretch—control the last few inches down.",
  },
  "ex-face-pull": {
    setup: "Set a rope attachment at upper-chest or eye height and step back until the cable is taut.",
    execution: "Pull the rope toward your forehead while spreading the handles apart and rotating thumbs backward.",
    cue: "Finish in a double-biceps pose so your rear delts and external rotators do the work.",
  },
  "ex-reverse-pec-deck": {
    setup: "Sit facing the pad with chest supported and arms extended straight ahead at shoulder height.",
    execution: "Sweep handles out and back in a wide arc until arms align with your torso, then return slowly.",
    cue: "Think about pushing your hands outward toward the walls rather than pinching your traps up.",
  },

  "ex-tricep-pushdown-rope": {
    setup: "Stand tall at a high pulley, grip the rope, and pin your elbows tightly to your ribs.",
    execution: "Extend your forearms straight down and pull the rope ends slightly apart at the bottom.",
    cue: "Keep upper arms frozen in place—only your elbow joint should move.",
  },
  "ex-overhead-cable-tricep-ext": {
    setup: "Face away from a low-to-mid pulley, step into a split stance, and position elbows high beside your head.",
    execution: "Extend your forearms forward and upward to full lockout, then let the cable stretch your triceps behind your head.",
    cue: "Keep elbows pointed forward rather than flaring wide to maximize long-head tension.",
  },
  "ex-ez-bar-skullcrusher": {
    setup: "Lie flat holding an EZ bar over your shoulders, then angle your upper arms slightly back (~15°).",
    execution: "Hinge only at the elbows to lower the bar behind your forehead, then extend back to the angled top position.",
    cue: "Angling the upper arms slightly back keeps constant tension on the triceps at lockout.",
  },
  "ex-close-grip-bench": {
    setup: "Lie flat with hands placed roughly shoulder-width apart (not touching) to protect your wrists.",
    execution: "Lower the bar to your lower chest with elbows tucked close to your sides, then press up powerfully.",
    cue: "Keep forearms stacked directly under the bar throughout the entire press.",
  },

  "ex-pull-up": {
    setup: "Hang from the bar with an overhand grip slightly wider than shoulder width and core engaged.",
    execution: "Pull your shoulder blades down first, then drive your elbows toward your hips until your chin clears the bar.",
    cue: "Lower all the way to a full dead-hang stretch on every rep without kipping.",
  },
  "ex-assisted-pull-up": {
    setup: "Select counterweight, kneel or stand steadily on the pad, and take an overhand grip just outside shoulder width.",
    execution: "Pull your chest toward the bar by driving elbows down, pause at the top, and lower with control.",
    cue: "Use the pad to practice full range of motion and strict tempo rather than bouncing at the bottom.",
  },
  "ex-chin-up": {
    setup: "Grip the bar with palms facing you (supinated) at shoulder width from a full hang.",
    execution: "Pull smoothly until your chin passes the bar, squeezing both lats and biceps, then lower slowly.",
    cue: "Keep your chest proud toward the bar instead of rounding your shoulders forward.",
  },
  "ex-lat-pulldown": {
    setup: "Lock your thighs under the pad, take a medium-wide overhand grip, and lean back slightly (~15°).",
    execution: "Pull the bar down to your upper chest by driving elbows toward your sides, then extend fully overhead.",
    cue: "Avoid jerking your torso backward—keep your chest tall and pull smoothly.",
  },
  "ex-barbell-bent-over-row": {
    setup: "Hinge at the hips to ~45° with a flat back, soft knees, and bar hanging directly under your shoulders.",
    execution: "Row the bar into your lower ribs/navel, squeeze your upper back, and lower with control.",
    cue: "Keep your torso angle steady—don't stand upright to heave the weight up.",
  },
  "ex-seated-cable-row": {
    setup: "Brace your feet on the platform with knees slightly bent and sit tall with a neutral spine.",
    execution: "Pull the handle smoothly to your lower stomach while driving elbows back past your torso.",
    cue: "Let your shoulder blades protract slightly forward on the stretch, then retract cleanly on the pull.",
  },
  "ex-chest-supported-row": {
    setup: "Set the chest pad so your torso is fully supported and arms reach the handles cleanly.",
    execution: "Row the handles back toward your hips/ribs, pause at peak contraction, and lower slowly.",
    cue: "Keep your chest pressed against the pad so your lower back stays completely out of the lift.",
  },
  "ex-single-arm-db-row": {
    setup: "Brace one hand and knee on a flat bench with a flat back and your opposite foot planted wide.",
    execution: "Pull the dumbbell in an arc toward your hip pocket (not straight up to the shoulder), then lower to a full stretch.",
    cue: "Keep your shoulders level—avoid twisting your torso open to cheat the weight up.",
  },
  "ex-straight-arm-pulldown": {
    setup: "Stand facing a high pulley, hinge slightly at the hips, and hold the bar with straight (softly unlocked) arms.",
    execution: "Sweep the bar down in a smooth arc to your thighs using your lats, then return overhead with control.",
    cue: "Keep your elbows locked at the same slight angle so triceps don't take over.",
  },
  "ex-barbell-shrug": {
    setup: "Stand tall holding a barbell at thigh level with arms completely straight.",
    execution: "Elevate your shoulders straight up toward your ears, hold 1 full second at the top, and lower slowly.",
    cue: "Move straight up and down—skip rolling your shoulders in circles.",
  },
  "ex-back-extension": {
    setup: "Position the pad just below your hip crease so your pelvis can hinge freely.",
    execution: "Lower your torso with a neutral spine, then extend up using glutes and lower back until your body forms a straight line.",
    cue: "Stop at a neutral straight line—avoid hyperextending far past parallel.",
  },

  "ex-barbell-bicep-curl": {
    setup: "Stand tall holding a barbell shoulder-width apart with elbows tucked at your sides.",
    execution: "Curl the bar up toward your shoulders without swinging your hips, squeeze, and lower for 2–3 seconds.",
    cue: "Keep your elbows stationary by your ribs—avoid letting them drift far forward.",
  },
  "ex-ez-bar-preacher-curl": {
    setup: "Adjust the seat so your armpits rest snugly over the top of the preacher pad.",
    execution: "Curl the EZ bar up smoothly, then lower almost to full extension under strict control.",
    cue: "Keep the backs of your upper arms glued to the pad so momentum can't help.",
  },
  "ex-incline-db-curl": {
    setup: "Recline on a 45° bench and let your arms hang straight down behind your torso.",
    execution: "Curl both dumbbells up while keeping elbows pointed at the floor, then lower to a deep bicep stretch.",
    cue: "Don't swing your elbows forward—the stretch behind your torso is what targets the long head.",
  },
  "ex-hammer-curl": {
    setup: "Stand tall holding dumbbells at your sides with palms facing each other (neutral grip).",
    execution: "Curl the weights up toward your shoulders while keeping thumbs pointed upward, then lower slowly.",
    cue: "Keep wrists completely neutral to target the brachialis and forearms effectively.",
  },
  "ex-cable-bicep-curl": {
    setup: "Stand facing a low pulley holding a straight or EZ attachment with elbows pinned to your sides.",
    execution: "Curl the bar upward smoothly against constant cable tension, pause at the top, and lower under control.",
    cue: "Keep your torso still and resist leaning backward as the set gets hard.",
  },

  "ex-barbell-back-squat": {
    setup: "Rest the bar across your upper traps, brace your core with a deep breath, and set feet shoulder-width apart.",
    execution: "Sit hips back and bend knees together until thighs reach at least parallel, then drive up through mid-foot.",
    cue: "Keep your chest proud and knees tracking directly over your toes.",
  },
  "ex-barbell-front-squat": {
    setup: "Rest the bar on your front delts with elbows driven high and torso upright.",
    execution: "Descend straight down between your heels while keeping elbows high, then stand tall.",
    cue: "High elbows keep the bar balanced and prevent your upper back from rounding forward.",
  },
  "ex-hack-squat": {
    setup: "Press your back and shoulders flat into the sled pad and place feet low-to-mid on the platform.",
    execution: "Lower slowly until knees reach deep flexion while keeping heels planted, then drive the sled up.",
    cue: "Keep your lower back glued to the pad at the bottom—don't let your hips curl off.",
  },
  "ex-leg-press": {
    setup: "Sit with glutes and lower back flat against the pad and place feet shoulder-width on the sled.",
    execution: "Lower the sled until knees reach ~90° (or as deep as your lower back stays flat), then press up without locking knees hard.",
    cue: "Never let your tailbone lift off the seat at the bottom of the rep.",
  },
  "ex-bulgarian-split-squat": {
    setup: "Place your rear laces on a bench behind you, hop your front foot forward, and hold dumbbells at your sides.",
    execution: "Drop your back knee toward the floor with a slight forward torso lean, then drive up through your front heel.",
    cue: "Keep ~80% of your weight on the front leg rather than pushing off the rear bench.",
  },
  "ex-leg-extension": {
    setup: "Align your knee joint with the machine pivot and set the ankle pad just above your shoes.",
    execution: "Extend your shins smoothly until legs are straight, pause 1 second at full quad contraction, and lower slowly.",
    cue: "Hold the side handles tightly so your hips stay pinned to the seat.",
  },
  "ex-conventional-deadlift": {
    setup: "Stand with mid-foot under the bar, hinge to grip just outside shins, pull slack out, and flatten your back.",
    execution: "Push the floor away with your legs while keeping the bar dragging up your shins, then lock hips through at the top.",
    cue: "Think 'leg press the floor away' off the ground rather than yanking with your lower back.",
  },
  "ex-trap-bar-deadlift": {
    setup: "Step inside the hex bar, center your feet, grip the handles, and set your chest tall with a braced core.",
    execution: "Drive straight up through mid-foot to standing lockout, then lower under control back to the floor.",
    cue: "Keep your shoulders directly over the handles for a balanced, joint-friendly pull.",
  },
  "ex-romanian-deadlift-barbell": {
    setup: "Start standing tall with the barbell at thighs, soft knees (~15° bend), and shoulder blades packed.",
    execution: "Push your hips straight back while sliding the bar down your thighs until you feel a deep hamstring stretch, then drive hips forward.",
    cue: "Stop lowering as soon as your hips stop moving backward—going deeper only rounds your lower back.",
  },
  "ex-romanian-deadlift-db": {
    setup: "Hold dumbbells in front of your thighs with soft knees and a neutral spine.",
    execution: "Hinge hips backward while keeping dumbbells grazing your legs, then squeeze glutes to stand tall.",
    cue: "Imagine closing a car door behind you with your hips while keeping lats engaged.",
  },
  "ex-lying-leg-curl": {
    setup: "Lie prone with knees just off the edge of the bench and the roller pad resting above your heels.",
    execution: "Curl your heels toward your glutes smoothly, squeeze for a beat, and lower with control.",
    cue: "Press your hips firmly down into the bench so your lower back doesn't arch up.",
  },
  "ex-seated-leg-curl": {
    setup: "Lock the lap pad snugly over your thighs and align your knees with the machine's pivot point.",
    execution: "Curl your heels down and back underneath the seat, hold briefly, and return slowly.",
    cue: "Keep your toes pulled slightly upward (dorsiflexed) for a stronger hamstring contraction.",
  },
  "ex-hip-thrust-barbell": {
    setup: "Rest your upper back (bottom of shoulder blades) against the bench with a padded barbell across your hip crease.",
    execution: "Drive through your heels to lift hips into a flat tabletop with shins vertical at the top, then lower smoothly.",
    cue: "Keep your chin tucked and ribs down—tuck your pelvis at the top instead of arching your lower back.",
  },
  "ex-hip-adduction": {
    setup: "Sit tall with your back against the pad and knees resting comfortably inside the thigh pads.",
    execution: "Squeeze your knees together smoothly, pause for a beat, and let the pads open back to a controlled stretch.",
    cue: "Move smoothly without slamming the weight stack between reps.",
  },
  "ex-standing-calf-raise": {
    setup: "Place the balls of your feet on the edge of the block with knees straight (not hyperextended).",
    execution: "Lower heels into a full bottom stretch for 1–2 seconds, then press high onto your big toes.",
    cue: "Pause briefly at the bottom to eliminate Achilles tendon bounce.",
  },
  "ex-seated-calf-raise": {
    setup: "Place the knee pad snugly over your lower thighs with balls of your feet on the platform.",
    execution: "Drop heels into a deep stretch, then push up as high as possible onto your toes and pause.",
    cue: "Full stretch at the bottom and full squeeze at the top build the soleus best.",
  },

  "ex-hanging-leg-raise": {
    setup: "Hang from a pull-up bar with shoulders slightly engaged so you don't swing.",
    execution: "Raise your legs up while curling your pelvis toward your ribcage, then lower slowly without swinging.",
    cue: "Curl your tailbone up at the top—simply swinging legs to 90° works mostly hip flexors.",
  },
  "ex-cable-crunch": {
    setup: "Kneel facing a high pulley holding the rope ends anchored beside your ears.",
    execution: "Keep hips stationary and round your upper spine downward, bringing elbows toward your thighs.",
    cue: "Flex your spine like a crunch—don't sit your hips back onto your heels.",
  },
  "ex-ab-wheel-rollout": {
    setup: "Kneel on a mat holding the wheel under your shoulders, squeeze glutes, and brace into a slight hollow body.",
    execution: "Roll forward slowly as far as you can without your lower back sagging, then pull back with your abs and lats.",
    cue: "Keep your pelvis tucked—stop the rollout the instant you feel your lower back start to arch.",
  },
  "ex-plank": {
    setup: "Rest forearms on the floor with elbows under shoulders and toes planted.",
    execution: "Squeeze glutes, brace abs hard, and hold a straight line from ears through hips to heels.",
    cue: "Gently pull elbows toward toes isometrically to double core engagement.",
  },
  "ex-cable-woodchopper": {
    setup: "Stand sideways to a high pulley with feet wider than shoulder width and arms extended.",
    execution: "Rotate your torso and pivot your trail foot to sweep the handle diagonally across toward your opposite hip.",
    cue: "Drive the rotation from your core and hips rather than pulling solely with your arms.",
  },

  "ex-kettlebell-swing": {
    setup: "Stand behind the bell, hinge at the hips with a flat back, and hike the bell back high between your thighs.",
    execution: "Snap your hips forward explosively to float the kettlebell to chest height, then let gravity guide it back into the hinge.",
    cue: "This is a hip hinge, not a squat—your arms are just straps while glutes generate the power.",
  },
  "ex-treadmill-run": {
    setup: "Stand tall with a slight forward lean from the ankles, shoulders relaxed, and elbows bent at ~90°.",
    execution: "Land lightly under your center of mass with quick, rhythmic cadence and smooth arm swing.",
    cue: "Avoid overstriding ahead of your hips or holding onto the side rails.",
  },
  "ex-rowing-machine": {
    setup: "Strap feet securely, sit tall at the catch with shins vertical, arms straight, and shoulders slightly ahead of hips.",
    execution: "Drive back in sequence: Legs → slight Body lean → Arms pull to lower ribs; recover in reverse: Arms → Body → Legs.",
    cue: "Remember the rhythm: 1 count powerful drive back, 2 counts relaxed slide forward.",
  },
};

export function getExerciseGifUrl(exerciseId: string): string | null {
  return exerciseId in EXERCISE_GUIDES ? `/exercises/${exerciseId}.gif` : null;
}

export function getExerciseGuide(exerciseId: string): ExerciseGuide | null {
  return EXERCISE_GUIDES[exerciseId] ?? null;
}
