// autopilot.js — the network call the AI player makes.
//
// One call turns a sentence into a list of steps, and `plan.js` then carries
// them out locally at whatever speed the emulator manages, with nothing on
// the network. The only other time the model is asked anything is when a step
// has failed every way the app knows of trying it: then it is told what
// happened and asked for a way round.
//
// The key lives in a Supabase Edge Function (`supabase/functions/gba-policy`),
// never here. This file only knows the function's name.

import { sb, configured } from "../../../shared/client.js";

export const available = configured;

/** Whatever the function actually said, rather than "non-2xx status code".
 *  supabase-js reports a 4xx as an opaque error with the response tucked into
 *  `context`; unwrapping it is the difference between a fix and a guess. */
async function reason(error) {
  try {
    const body = await error.context.json();
    if (body && body.error) return body.error;
  } catch {
    // No JSON body, or no response at all. Fall through.
  }
  return error.message || "The policy service did not answer.";
}

/**
 * Turn a sentence into a plan. Throws with something readable on failure —
 * this is shown to the person who typed the sentence.
 *
 * `failed` is for asking again: `{ done, step, reason }`, in words.
 */
export async function compile(prompt, situation, failed = null) {
  if (!sb) {
    throw new Error("This build has no backend configured, so there is nothing to ask.");
  }
  const { data } = await sb.auth.getSession();
  if (!data || !data.session) {
    throw new Error("Sign in first — the policy service only answers signed-in players.");
  }

  const result = await sb.functions.invoke("gba-policy", {
    // `version` is how the function knows it is not talking to a tab from
    // before plans had steps, which it still answers the old way.
    body: { version: 2, prompt, ...situation, ...(failed ? { failed } : {}) },
  });
  if (result.error) throw new Error(await reason(result.error));
  const plan = result.data && (result.data.plan || result.data.policy);
  if (!plan) throw new Error("The policy service answered with nothing runnable.");
  // An older function than this app only ever grinds. That is one step.
  if (!plan.steps && plan.task === "grind") {
    return { name: plan.name, summary: plan.summary, cannot: null, steps: [{ do: "train", slot: plan.slot, level: plan.stopAtLevel, place: plan.spotMap || null }] };
  }
  return plan;
}
