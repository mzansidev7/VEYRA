import { useState, type ComponentProps, type ReactNode } from "react";
import {
  Image,
  StyleSheet,
  View,
  type ImageStyle,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import VeyraLoader from "./VeyraLoader";

type Props = Omit<ComponentProps<typeof Image>, "children" | "style"> & {
  children?: ReactNode;
  imageStyle?: StyleProp<ImageStyle>;
  style?: StyleProp<ViewStyle>;
  loaderSize?: number;
  loaderImageSize?: number;
};

function getSourceKey(
  source: ImageSourcePropType | null | undefined,
): string | null {
  if (!source) return null;
  const sources = Array.isArray(source) ? source : [source];
  const uris = sources.flatMap((item) => {
    if (typeof item === "string") return [item];
    if (
      typeof item === "object" &&
      item !== null &&
      "uri" in item &&
      typeof item.uri === "string"
    ) {
      return [item.uri];
    }
    return [];
  });
  return uris.length > 0 ? uris.join("|") : null;
}

export default function VeyraImage({
  source,
  style,
  imageStyle,
  onLoadStart,
  onLoadEnd,
  onError,
  loaderSize = 16,
  loaderImageSize = 18,
  children,
  ...props
}: Props) {
  const sourceKey = getSourceKey(source);
  const [loadedSourceKey, setLoadedSourceKey] = useState<string | null>(null);
  const isLoading = sourceKey !== null && loadedSourceKey !== sourceKey;
  const flattenedStyle = StyleSheet.flatten(style);
  const imageBorderRadius = flattenedStyle?.borderRadius;
  const scaledLoaderSize = Math.min(loaderSize, 22);
  const scaledImageSize = Math.min(loaderImageSize, 24);
  const imageWidth =
    typeof flattenedStyle?.width === "number" ? flattenedStyle.width : 54;
  const imageHeight =
    typeof flattenedStyle?.height === "number" ? flattenedStyle.height : 54;
  const loaderScale = Math.max(
    0.55,
    Math.min(1, Math.min(imageWidth, imageHeight) / 54),
  );

  return (
    <View style={style}>
      <Image
        {...props}
        source={source}
        style={[
          StyleSheet.absoluteFill,
          imageBorderRadius === undefined
            ? null
            : { borderRadius: imageBorderRadius },
          imageStyle,
        ]}
        onLoadStart={() => {
          if (sourceKey !== null) setLoadedSourceKey(null);
          onLoadStart?.();
        }}
        onLoadEnd={() => {
          if (sourceKey !== null) setLoadedSourceKey(sourceKey);
          onLoadEnd?.();
        }}
        onError={(
          event: Parameters<NonNullable<Props["onError"]>>[0],
        ) => {
          if (sourceKey !== null) setLoadedSourceKey(sourceKey);
          onError?.(event);
        }}
      />
      {isLoading ? (
        <View pointerEvents="none" style={styles.loadingOverlay}>
          <View
            style={[
              styles.loaderScale,
              {
                transform: [
                  {
                    scale: loaderScale,
                  },
                ],
              },
            ]}
          >
            <VeyraLoader
              size={scaledLoaderSize}
              imageWidth={scaledImageSize}
              imageHeight={scaledImageSize}
              imageMarginBottom={0}
              loaderShown={false}
              label="Loading image"
            />
          </View>
        </View>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.12)",
  },
  loaderScale: {
    alignItems: "center",
    justifyContent: "center",
  },
});
