import type { Transition, Variants } from 'motion/react';
import { motionTokens } from './tokens';

const { duration, easing, distance, scale } = motionTokens;
export const motionTransitions = {
  enter: { duration: duration.normal, ease: easing.standard },
  exit: { duration: duration.fast, ease: easing.exit },
  overlayEnter: { duration: duration.normal, ease: easing.standard },
  drawerEnter: { duration: duration.moderate, ease: easing.drawer },
  press: { duration: duration.fast, ease: easing.standard },
  immediate: { duration: 0 },
} satisfies Record<string, Transition>;

export type Direction = -1 | 1;
export const motionVariants = {
  fade: {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: motionTransitions.enter },
    exit: { opacity: 0, transition: motionTransitions.exit },
  },
  fadeUp: {
    hidden: { opacity: 0, y: distance.subtle },
    visible: { opacity: 1, y: 0, transition: motionTransitions.enter },
    exit: { opacity: 0, y: distance.subtle, transition: motionTransitions.exit },
  },
  fadeDown: {
    hidden: { opacity: 0, y: -distance.subtle },
    visible: { opacity: 1, y: 0, transition: motionTransitions.enter },
    exit: { opacity: 0, y: -distance.subtle, transition: motionTransitions.exit },
  },
  dialog: {
    hidden: { opacity: 0, scale: scale.dialogInitial, y: distance.subtle },
    visible: { opacity: 1, scale: 1, y: 0, transition: motionTransitions.overlayEnter },
    exit: { opacity: 0, scale: scale.dialogInitial, y: distance.subtle, transition: motionTransitions.exit },
  },
  drawer: {
    hidden: (direction: Direction = 1) => ({ opacity: 0, x: distance.medium * direction }),
    visible: { opacity: 1, x: 0, transition: motionTransitions.drawerEnter },
    exit: (direction: Direction = 1) => ({ opacity: 0, x: distance.medium * direction, transition: motionTransitions.exit }),
  },
  press: {
    visible: { scale: 1, transition: motionTransitions.press },
    pressed: { scale: scale.pressed, transition: motionTransitions.press },
  },
  crossfade: {
    hidden: { opacity: .65 },
    visible: { opacity: 1, transition: motionTransitions.enter },
    exit: { opacity: 0, transition: motionTransitions.exit },
  },
  listItem: {
    hidden: { opacity: 0, y: distance.subtle },
    visible: { opacity: 1, y: 0, transition: motionTransitions.enter },
    exit: { opacity: 0, y: -distance.subtle, transition: motionTransitions.exit },
  },
  success: {
    hidden: { opacity: 0, scale: scale.dialogInitial },
    visible: { opacity: 1, scale: 1, transition: motionTransitions.enter },
    exit: { opacity: 0, transition: motionTransitions.exit },
  },
  checkmark: {
    hidden: { pathLength: 0 },
    visible: { pathLength: 1, transition: motionTransitions.enter },
  },
  directional: {
    hidden: (direction: Direction = 1) => ({ opacity: .65, x: distance.subtle * direction }),
    visible: { opacity: 1, x: 0, transition: motionTransitions.enter },
    exit: (direction: Direction = 1) => ({ opacity: 0, x: -distance.subtle * direction, transition: motionTransitions.exit }),
  },
} satisfies Record<string, Variants>;
