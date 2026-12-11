import { createElement, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import type { SystemColors } from "../systemColors";

type Props = {
  value: string;
  onChange: (value: string) => void;
  colors: SystemColors;
  disabled?: boolean;
};

const MINIMUM_DATE = new Date(1900, 0, 1);

export function BirthdayField({
  value,
  onChange,
  colors,
  disabled = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(() => getPickerDate(value));
  const maximumDate = getMaximumDate();

  if (Platform.OS === "web") {
    return (
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.text }]}>Birthday</Text>
        {createElement("input", {
          "aria-label": "Birthday",
          type: "date",
          value,
          min: "1900-01-01",
          max: formatDate(maximumDate),
          disabled,
          onChange: (event: Event) =>
            onChange((event.currentTarget as HTMLInputElement).value),
          style: {
            boxSizing: "border-box",
            width: "100%",
            height: 50,
            padding: "0 14px",
            border: `1px solid ${colors.border}`,
            borderRadius: 13,
            color: colors.text,
            backgroundColor: colors.inputBackground,
            fontSize: 13,
            fontFamily: "inherit",
            opacity: disabled ? 0.65 : 1,
          },
        })}
      </View>
    );
  }

  const openPicker = () => {
    setDraftDate(getPickerDate(value));
    setOpen(true);
  };

  const handleChange = (
    event: DateTimePickerEvent,
    selectedDate?: Date,
  ) => {
    if (Platform.OS === "android") {
      setOpen(false);
      if (event.type === "set" && selectedDate) {
        onChange(formatDate(selectedDate));
      }
      return;
    }
    if (selectedDate) setDraftDate(selectedDate);
  };

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>Birthday</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Birthday: ${value || "Choose your date"}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={openPicker}
        style={[
          styles.input,
          {
            backgroundColor: colors.inputBackground,
            borderColor: colors.border,
            opacity: disabled ? 0.65 : 1,
          },
        ]}
      >
        <Text style={{ color: value ? colors.text : colors.textMuted }}>
          {value || "Choose your date"}
        </Text>
      </Pressable>

      {Platform.OS === "ios" ? (
        <Modal
          animationType="slide"
          transparent
          visible={open}
          onRequestClose={() => setOpen(false)}
        >
          <View style={styles.modalBackdrop}>
            <View
              style={[
                styles.modalContent,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <View
                style={[styles.modalHandle, { backgroundColor: colors.border }]}
              />
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                Choose your birthday
              </Text>
              <View style={styles.modalActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setOpen(false)}
                  style={[
                    styles.modalActionButton,
                    { backgroundColor: colors.surfaceSecondary },
                  ]}
                >
                  <Text style={[styles.actionText, { color: colors.textSecondary }]}>
                    Cancel
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    onChange(formatDate(draftDate));
                    setOpen(false);
                  }}
                  style={[
                    styles.modalActionButton,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  <Text style={[styles.actionText, { color: colors.surface }]}>
                    Done
                  </Text>
                </Pressable>
              </View>
              <DateTimePicker
                value={draftDate}
                mode="date"
                display="spinner"
                minimumDate={MINIMUM_DATE}
                maximumDate={maximumDate}
                onChange={handleChange}
              />
            </View>
          </View>
        </Modal>
      ) : open ? (
        <DateTimePicker
          value={draftDate}
          mode="date"
          display="default"
          minimumDate={MINIMUM_DATE}
          maximumDate={maximumDate}
          onChange={handleChange}
        />
      ) : null}
    </View>
  );
}

function getPickerDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) {
    const date = new Date(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
    );
    if (
      date.getFullYear() === Number(match[1]) &&
      date.getMonth() === Number(match[2]) - 1 &&
      date.getDate() === Number(match[3])
    ) {
      return date;
    }
  }
  return getMaximumDate();
}

function getMaximumDate(): Date {
  const date = new Date();
  date.setFullYear(date.getFullYear() - 18);
  return date;
}

function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const styles = StyleSheet.create({
  field: { marginTop: 18 },
  label: { fontSize: 14, fontWeight: "700", marginBottom: 8 },
  input: {
    minHeight: 50,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 13,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.58)",
  },
  modalContent: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: 28,
    paddingHorizontal: 12,
    elevation: 14,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.18,
    shadowRadius: 20,
  },
  modalHandle: {
    width: 38,
    height: 4,
    alignSelf: "center",
    marginTop: 10,
    marginBottom: 14,
    borderRadius: 2,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "700",
    paddingHorizontal: 8,
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 9,
    paddingHorizontal: 8,
    paddingTop: 14,
    paddingBottom: 4,
  },
  modalActionButton: {
    minWidth: 82,
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 20,
  },
  actionText: { fontSize: 12, fontWeight: "700" },
});
