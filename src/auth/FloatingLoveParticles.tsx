import { useEffect, useRef } from "react";
import {
  Animated,
  Dimensions,
  Easing,
  Platform,
  StyleSheet,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";

type ParticleKind = "outline-heart" | "filled-heart" | "sparkle" | "dot";

type ParticleConfig = {
  kind: ParticleKind;
  left: number;
  top: number;
  size: number;
  color: string;
  opacity: number;
  duration: number;
  delay: number;
  drift: number;
  rotation: number;
};

const PARTICLES: ParticleConfig[] = [
  { kind: "outline-heart", left: 7, top: 28, size: 15, color: "#DDA8B8", opacity: 0.44, duration: 10800, delay: 0, drift: 12, rotation: -12 },
  { kind: "dot", left: 91, top: 19, size: 4, color: "#FFFFFF", opacity: 0.46, duration: 8600, delay: 900, drift: 8, rotation: 0 },
  { kind: "sparkle", left: 85, top: 34, size: 12, color: "#C9BCE5", opacity: 0.34, duration: 11900, delay: 1600, drift: 10, rotation: 18 },
  { kind: "filled-heart", left: 12, top: 49, size: 11, color: "#DDA8B8", opacity: 0.3, duration: 9700, delay: 2300, drift: 9, rotation: 14 },
  { kind: "outline-heart", left: 92, top: 55, size: 17, color: "#C9BCE5", opacity: 0.33, duration: 12500, delay: 700, drift: 14, rotation: 10 },
  { kind: "dot", left: 5, top: 66, size: 3, color: "#FFFFFF", opacity: 0.56, duration: 8000, delay: 1900, drift: 7, rotation: 0 },
  { kind: "sparkle", left: 8, top: 42, size: 9, color: "#F0C1D0", opacity: 0.33, duration: 11300, delay: 3100, drift: 11, rotation: -16 },
  { kind: "filled-heart", left: 88, top: 72, size: 10, color: "#C9BCE5", opacity: 0.27, duration: 10300, delay: 1200, drift: 8, rotation: -13 },
  { kind: "outline-heart", left: 17, top: 74, size: 13, color: "#DDA8B8", opacity: 0.31, duration: 12100, delay: 2800, drift: 10, rotation: 12 },
  { kind: "dot", left: 95, top: 43, size: 3, color: "#FFFFFF", opacity: 0.48, duration: 9300, delay: 3500, drift: 6, rotation: 0 },
  { kind: "sparkle", left: 82, top: 24, size: 8, color: "#E6DDF4", opacity: 0.34, duration: 10700, delay: 4100, drift: 9, rotation: 14 },
  { kind: "outline-heart", left: 4, top: 58, size: 12, color: "#C9BCE5", opacity: 0.3, duration: 11600, delay: 4700, drift: 13, rotation: -9 },
];

const BOKEH = [
  { left: 11, top: 37, size: 76, duration: 17800, delay: 0, drift: 12 },
  { left: 84, top: 51, size: 92, duration: 21300, delay: 1700, drift: -14 },
  { left: 77, top: 23, size: 56, duration: 16200, delay: 3100, drift: 10 },
];

type Motion = {
  x: Animated.Value;
  y: Animated.Value;
  opacity: Animated.Value;
  rotation: Animated.Value;
};

type Props = {
  animate: boolean;
  visible: boolean;
};

export function FloatingLoveParticles({ animate, visible }: Props) {
  const motions = useRef<Motion[]>(
    PARTICLES.map(() => ({
      x: new Animated.Value(0),
      y: new Animated.Value(0),
      opacity: new Animated.Value(0),
      rotation: new Animated.Value(0),
    })),
  ).current;
  const bokehOffsets = useRef(BOKEH.map(() => new Animated.Value(0))).current;
  const animations = useRef<Animated.CompositeAnimation[]>([]);

  useEffect(() => {
    animations.current.forEach((animation) => animation.stop());
    animations.current = [];

    if (!animate) {
      motions.forEach((motion, index) => {
        motion.x.setValue(0);
        motion.y.setValue(0);
        motion.opacity.setValue(PARTICLES[index].opacity * 0.55);
        motion.rotation.setValue(0);
      });
      bokehOffsets.forEach((offset) => offset.setValue(0));
      return;
    }

    const height = Dimensions.get("window").height;
    const useNativeDriver = Platform.OS !== "web";
    const particleAnimations = PARTICLES.map((particle, index) => {
      const motion = motions[index];
      return Animated.loop(
        Animated.sequence([
          Animated.delay(particle.delay),
          Animated.parallel([
            Animated.timing(motion.y, {
              toValue: -height * 0.7,
              duration: particle.duration,
              easing: Easing.linear,
              useNativeDriver,
            }),
            Animated.sequence([
              Animated.timing(motion.opacity, {
                toValue: particle.opacity,
                duration: 900,
                easing: Easing.out(Easing.quad),
                useNativeDriver,
              }),
              Animated.delay(particle.duration * 0.45),
              Animated.timing(motion.opacity, {
                toValue: 0,
                duration: 1900,
                easing: Easing.in(Easing.quad),
                useNativeDriver,
              }),
            ]),
            Animated.sequence([
              Animated.timing(motion.x, {
                toValue: particle.drift,
                duration: particle.duration / 3,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver,
              }),
              Animated.timing(motion.x, {
                toValue: -particle.drift,
                duration: particle.duration / 3,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver,
              }),
              Animated.timing(motion.x, {
                toValue: 0,
                duration: particle.duration / 3,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver,
              }),
            ]),
            Animated.sequence([
              Animated.timing(motion.rotation, {
                toValue: particle.rotation,
                duration: particle.duration / 2,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver,
              }),
              Animated.timing(motion.rotation, {
                toValue: 0,
                duration: particle.duration / 2,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver,
              }),
            ]),
          ]),
          Animated.timing(motion.y, {
            toValue: 0,
            duration: 1,
            useNativeDriver,
          }),
        ]),
      );
    });

    const bokehAnimations = BOKEH.map((light, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(light.delay),
          Animated.timing(bokehOffsets[index], {
            toValue: light.drift,
            duration: light.duration / 2,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver,
          }),
          Animated.timing(bokehOffsets[index], {
            toValue: -light.drift,
            duration: light.duration / 2,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver,
          }),
          Animated.timing(bokehOffsets[index], {
            toValue: 0,
            duration: 1,
            useNativeDriver,
          }),
        ]),
      ),
    );

    animations.current = [...particleAnimations, ...bokehAnimations];
    animations.current.forEach((animation) => animation.start());

    return () => {
      animations.current.forEach((animation) => animation.stop());
      motions.forEach((motion) => {
        motion.x.stopAnimation();
        motion.y.stopAnimation();
        motion.opacity.stopAnimation();
        motion.rotation.stopAnimation();
      });
      bokehOffsets.forEach((offset) => offset.stopAnimation());
    };
  }, [animate, bokehOffsets, motions]);

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.layer, !visible && styles.hidden]}
    >
      {BOKEH.map((light, index) => (
        <Animated.View
          key={`bokeh-${index}`}
          style={[
            styles.bokeh,
            {
              left: `${light.left}%`,
              top: `${light.top}%`,
              width: light.size,
              height: light.size,
              transform: [{ translateX: bokehOffsets[index] }],
            },
          ]}
        />
      ))}
      {PARTICLES.map((particle, index) => {
        const motion = motions[index];
        return (
          <Animated.View
            key={`particle-${index}`}
            style={[
              styles.particle,
              {
                left: `${particle.left}%`,
                top: `${particle.top}%`,
                width: particle.size,
                height: particle.size,
                opacity: motion.opacity,
                transform: [
                  { translateX: motion.x },
                  { translateY: motion.y },
                  {
                    rotate: motion.rotation.interpolate({
                      inputRange: [-24, 24],
                      outputRange: ["-24deg", "24deg"],
                    }),
                  },
                ],
              },
            ]}
          >
            <ParticleShape particle={particle} />
          </Animated.View>
        );
      })}
    </View>
  );
}

function ParticleShape({ particle }: { particle: ParticleConfig }) {
  if (particle.kind === "dot") {
    return (
      <View
        style={[
          styles.dot,
          {
            backgroundColor: particle.color,
            width: particle.size,
            height: particle.size,
          },
        ]}
      />
    );
  }

  if (particle.kind === "sparkle") {
    return (
      <Svg width={particle.size} height={particle.size} viewBox="0 0 24 24">
        <Path
          d="M12 2.5 14.6 9.4 21.5 12l-6.9 2.6L12 21.5l-2.6-6.9L2.5 12l6.9-2.6L12 2.5Z"
          fill={particle.color}
        />
      </Svg>
    );
  }

  return (
    <Svg width={particle.size} height={particle.size} viewBox="0 0 24 24">
      {particle.kind === "outline-heart" ? (
        <Path
          d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"
          fill="none"
          stroke={particle.color}
          strokeWidth={1.7}
          strokeLinejoin="round"
        />
      ) : (
        <Path
          d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"
          fill={particle.color}
        />
      )}
    </Svg>
  );
}

const styles = StyleSheet.create({
  layer: {
    zIndex: 1,
    overflow: "hidden",
  },
  hidden: {
    opacity: 0,
  },
  particle: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    borderRadius: 999,
  },
  bokeh: {
    position: "absolute",
    borderRadius: 999,
    backgroundColor: "rgba(201,188,229,0.055)",
    shadowColor: "#DDA8B8",
    shadowOpacity: 0.15,
    shadowRadius: 22,
  },
});
