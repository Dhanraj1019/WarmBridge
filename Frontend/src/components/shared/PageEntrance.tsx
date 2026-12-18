import type { ReactNode } from "react";
import { LazyMotion, m as motion, useReducedMotion } from "motion/react";

const loadFeatures = () =>
  import("../../lib/motionFeatures").then((module) => module.default);

export function PageEntrance({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <LazyMotion features={loadFeatures} strict>
      <motion.div
        className={className}
        initial={reduceMotion ? false : { opacity: 0.98, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.18, ease: "easeOut" }}
      >
        {children}
      </motion.div>
    </LazyMotion>
  );
}
