import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import {
  changeMyStaffPassword,
  changeStaffMemberStatus,
  changeStaffRoleAssignment,
  getMyStaffProfile,
  getStaffManagementData,
  getStaffRoleCatalog,
  getStaffSystemOverview,
  inviteStaffMember,
  updateMyStaffProfile,
  updateMyStaffAvailability,
  type StaffAccountProfile,
  type ManagedStaffMember,
  type StaffRole,
  type StaffSystemOverview,
} from "../../data/staffAdmin";
import { STAFF_COLORS as COLORS, STAFF_LAYOUT } from "./staffTheme";
import {
  getStaffAuditEvents,
  type StaffAuditEvent,
} from "../../data/staffSystem";
import {
  createProfilePhotoUrls,
  removeProfilePhotos,
  uploadProfilePhoto,
} from "../../data/profilePhotos";
import { StaffSecuritySettings } from "./StaffSecuritySettings";
import { StaffNotificationsSettings } from "./StaffNotificationsSettings";
import { StaffHelpSupportSettings } from "./StaffHelpSupportSettings";

type AdminView = "account" | "staff" | "roles" | "audit" | "settings";
type PendingAction = {
  staffMemberId: string;
  action: "suspend" | "reactivate" | "grant" | "revoke";
  roleCode?: string;
};

function formatAuditTimestamp(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

function ActionButton({
  label,
  onPress,
  secondary = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.actionButton,
        secondary && styles.secondaryButton,
        disabled && styles.disabledButton,
      ]}
    >
      <Text style={[styles.actionButtonText, secondary && styles.secondaryButtonText]}>
        {label}
      </Text>
    </Pressable>
  );
}

function StaffRow({
  member,
  roles,
  canManageRoles,
  onAction,
}: {
  member: ManagedStaffMember;
  roles: StaffRole[];
  canManageRoles: boolean;
  onAction: (action: PendingAction) => void;
}) {
  const [selectedRole, setSelectedRole] = useState("");
  const role = roles.find((item) => item.code === selectedRole);
  const assigned = member.roles.some((item) => item.code === selectedRole);
  return (
    <View style={styles.memberRow}>
      <View style={styles.memberHeader}>
        <View style={styles.memberCopy}>
          <Text style={styles.memberName}>{member.fullName}</Text>
          <Text style={styles.memberEmail}>{member.email}</Text>
        </View>
        <Text style={styles.status}>{member.status}</Text>
      </View>
      <View style={styles.chipRow}>
        {member.roles.length ? (
          member.roles.map((item) => (
            <View key={item.code} style={styles.chip}>
              <Text style={styles.chipText}>{item.name}</Text>
            </View>
          ))
        ) : (
          <Text style={styles.secondaryText}>No active roles</Text>
        )}
      </View>
      <View style={styles.actionsRow}>
        {member.status === "active" ? (
          <ActionButton
            label="Suspend"
            onPress={() =>
              onAction({ staffMemberId: member.id, action: "suspend" })
            }
            secondary
          />
        ) : null}
        {member.status === "suspended" ? (
          <ActionButton
            label="Reactivate"
            onPress={() =>
              onAction({ staffMemberId: member.id, action: "reactivate" })
            }
            secondary
          />
        ) : null}
      </View>
      {canManageRoles && member.status !== "disabled" ? (
        <View style={styles.roleActionRow}>
          <ScrollView
            contentContainerStyle={styles.tabScrollContent}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.tabScrollView}
          >
            <View style={styles.chipRow}>
              {roles.map((item) => {
                const current = item.code === selectedRole;
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={item.code}
                    onPress={() => setSelectedRole(current ? "" : item.code)}
                    style={[styles.selectableChip, current && styles.selectedChip]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        current && styles.selectedChipText,
                      ]}
                    >
                      {item.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
          {role ? (
            <ActionButton
              label={assigned ? "Revoke role" : "Assign role"}
              onPress={() =>
                onAction({
                  staffMemberId: member.id,
                  action: assigned ? "revoke" : "grant",
                  roleCode: role.code,
                })
              }
              secondary
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function StaffAdministrationScreen({
  canManageStaff,
  canManageRoles,
  canViewAudit,
  canManageSystem,
  canOpenSupport,
  onOpenSupport,
  onBack,
}: {
  canManageStaff: boolean;
  canManageRoles: boolean;
  canViewAudit: boolean;
  canManageSystem: boolean;
  canOpenSupport: boolean;
  onOpenSupport: () => void;
  onBack: () => void;
}) {
  const views = useMemo(
    () =>
      [
        "account" as const,
        canManageStaff ? ("staff" as const) : null,
        canManageRoles ? ("roles" as const) : null,
        canViewAudit ? ("audit" as const) : null,
        canManageSystem ? ("settings" as const) : null,
      ].filter((view): view is AdminView => view !== null),
    [canManageRoles, canManageStaff, canManageSystem, canViewAudit],
  );
  const [view, setView] = useState<AdminView>(views[0] ?? "staff");
  const [staff, setStaff] = useState<ManagedStaffMember[]>([]);
  const [staffTotal, setStaffTotal] = useState(0);
  const [staffPage, setStaffPage] = useState(1);
  const [roles, setRoles] = useState<StaffRole[]>([]);
  const [account, setAccount] = useState<StaffAccountProfile | null>(null);
  const [accountPhotoUri, setAccountPhotoUri] = useState<string | null>(null);
  const [selectedPhotoUri, setSelectedPhotoUri] = useState<string | null>(null);
  const [accountNameDraft, setAccountNameDraft] = useState("");
  const [accountSaving, setAccountSaving] = useState(false);
  const [availabilitySaving, setAvailabilitySaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [overview, setOverview] = useState<StaffSystemOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRoleCodes, setInviteRoleCodes] = useState<string[]>([]);
  const [auditEvents, setAuditEvents] = useState<StaffAuditEvent[]>([]);
  const [auditPage, setAuditPage] = useState(0);
  const [auditHasMore, setAuditHasMore] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [showAllAudit, setShowAllAudit] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const tasks: Array<Promise<void>> = [];
    tasks.push(
      getMyStaffProfile().then(async (profile) => {
        const signedPhoto = profile.profilePhotoPath
          ? await createProfilePhotoUrls([profile.profilePhotoPath])
          : [];
        setAccount(profile);
        setAccountNameDraft(profile.fullName);
        setAccountPhotoUri(signedPhoto[0] ?? null);
      }),
    );
    if (canManageStaff) {
      tasks.push(
        getStaffManagementData({
          page: staffPage,
          pageSize: 50,
          search: "",
          status: "all",
        }).then((result) => {
          setStaff(result.staff);
          setStaffTotal(result.total);
        }),
      );
    }
    if (canManageRoles) {
      tasks.push(
        getStaffRoleCatalog().then((catalog) => setRoles(catalog.roles)),
      );
    }
    if (canViewAudit && !showAllAudit) {
      tasks.push(
        getStaffAuditEvents(6, 0).then((events) => {
          setAuditEvents(events.slice(0, 5));
          setAuditHasMore(events.length > 5);
        }),
      );
    }
    if (canManageSystem) {
      tasks.push(getStaffSystemOverview().then(setOverview));
    }
    const results = await Promise.allSettled(tasks);
    const failures = results
      .filter(
        (result): result is PromiseRejectedResult =>
          result.status === "rejected",
      )
      .map((result) =>
        result.reason instanceof Error
          ? result.reason.message
          : "System administration data could not be loaded.",
      );
    if (failures.length) setError(failures.join(" "));
    setLoading(false);
  }, [
    canManageRoles,
    canManageStaff,
    canManageSystem,
    canViewAudit,
    showAllAudit,
    staffPage,
  ]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    if (!canViewAudit || view !== "audit" || !showAllAudit) return;
    let active = true;
    setAuditLoading(true);
    setError(null);
    void getStaffAuditEvents(26, auditPage * 25)
      .then((events) => {
        if (active) {
          setAuditEvents(events.slice(0, 25));
          setAuditHasMore(events.length > 25);
        }
      })
      .catch((auditError: unknown) => {
        if (active) {
          setAuditEvents([]);
          setAuditHasMore(false);
          setError(
            auditError instanceof Error
              ? auditError.message
              : "Audit events could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) setAuditLoading(false);
      });
    return () => {
      active = false;
    };
  }, [auditPage, canViewAudit, refreshKey, showAllAudit, view]);

  async function submitAction() {
    if (!pendingAction || reason.trim().length < 3) return;
    setSaving(true);
    setError(null);
    try {
      if (
        pendingAction.action === "suspend" ||
        pendingAction.action === "reactivate"
      ) {
        await changeStaffMemberStatus({
          staffMemberId: pendingAction.staffMemberId,
          action: pendingAction.action,
          reason: reason.trim(),
        });
      } else {
        if (!pendingAction.roleCode) {
          throw new Error("Choose a role before continuing.");
        }
        await changeStaffRoleAssignment({
          staffMemberId: pendingAction.staffMemberId,
          roleCode: pendingAction.roleCode,
          action: pendingAction.action,
          reason: reason.trim(),
        });
      }
      setPendingAction(null);
      setReason("");
      setNotice("The staff change was saved and recorded.");
      setStaffPage(1);
      setRefreshKey((key) => key + 1);
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "The staff change could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function submitInvite() {
    if (!inviteName.trim() || !inviteEmail.trim() || !inviteRoleCodes.length) {
      setError("Enter a name, email, and select at least one role.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await inviteStaffMember({
        fullName: inviteName.trim(),
        email: inviteEmail.trim(),
        roleCodes: inviteRoleCodes,
      });
      setInviteName("");
      setInviteEmail("");
      setInviteRoleCodes([]);
      setInviteOpen(false);
      setNotice("The invitation was sent and recorded.");
      setRefreshKey((key) => key + 1);
    } catch (inviteError) {
      setError(
        inviteError instanceof Error
          ? inviteError.message
          : "The staff invitation could not be sent.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function chooseProfilePhoto() {
    setError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (!result.canceled) {
        setSelectedPhotoUri(result.assets[0]?.uri ?? null);
      }
    } catch (pickerError) {
      setError(
        pickerError instanceof Error
          ? pickerError.message
          : "The photo library could not be opened.",
      );
    }
  }

  async function saveAccountDetails() {
    if (!account || !accountNameDraft.trim()) {
      setError("Enter your full name before saving.");
      return;
    }
    if (accountNameDraft.trim().length > 120) {
      setError("Your full name must be 120 characters or fewer.");
      return;
    }
    setAccountSaving(true);
    setError(null);
    setNotice(null);
    const previousPath = account.profilePhotoPath;
    let nextPath = previousPath;
    let uploadedPath: string | null = null;
    let profileSaved = false;
    try {
      if (selectedPhotoUri !== null) {
        if (selectedPhotoUri === "") {
          nextPath = null;
        } else {
          uploadedPath = await uploadProfilePhoto(
            account.userId,
            selectedPhotoUri,
          );
          nextPath = uploadedPath;
        }
      }
      await updateMyStaffProfile({
        fullName: accountNameDraft,
        profilePhotoPath: nextPath,
      });
      profileSaved = true;
      setAccount({
        ...account,
        fullName: accountNameDraft.trim(),
        profilePhotoPath: nextPath,
      });
      setSelectedPhotoUri(null);
      setNotice("Your staff profile was updated.");
      const signedPhoto = nextPath
        ? await createProfilePhotoUrls([nextPath])
        : [];
      setAccountPhotoUri(signedPhoto[0] ?? null);
      if (previousPath && previousPath !== nextPath) {
        try {
          await removeProfilePhotos([previousPath]);
        } catch (cleanupError) {
          setError(
            cleanupError instanceof Error
              ? `Profile saved, but the previous photo could not be removed: ${cleanupError.message}`
              : "Profile saved, but the previous photo could not be removed.",
          );
        }
      }
    } catch (saveError) {
      if (uploadedPath && !profileSaved) {
        try {
          await removeProfilePhotos([uploadedPath]);
        } catch (cleanupError) {
          setError(
            `${saveError instanceof Error ? saveError.message : "The profile could not be saved."} The new photo could not be cleaned up: ${cleanupError instanceof Error ? cleanupError.message : "unknown error."}`,
          );
          return;
        }
      }
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Your staff profile could not be updated.",
      );
    } finally {
      setAccountSaving(false);
    }
  }

  async function saveAvailability(
    availability: StaffAccountProfile["availability"],
  ) {
    setAvailabilitySaving(true);
    setError(null);
    setNotice(null);
    try {
      await updateMyStaffAvailability(availability);
      setAccount((current) =>
        current
          ? {
              ...current,
              availability,
              availabilityUpdatedAt: new Date().toISOString(),
            }
          : current,
      );
      setNotice("Your availability was updated.");
    } catch (availabilityError) {
      setError(
        availabilityError instanceof Error
          ? availabilityError.message
          : "Your availability could not be updated.",
      );
    } finally {
      setAvailabilitySaving(false);
    }
  }

  async function savePassword() {
    if (newPassword.length < 8) {
      setError("Your new password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The new password and confirmation do not match.");
      return;
    }
    setPasswordSaving(true);
    setError(null);
    setNotice(null);
    try {
      await changeMyStaffPassword({
        currentPassword,
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice("Your password was changed.");
    } catch (passwordError) {
      setError(
        passwordError instanceof Error
          ? passwordError.message
          : "Your password could not be changed.",
      );
    } finally {
      setPasswordSaving(false);
    }
  }

  const tabLabels: Record<AdminView, string> = {
    account: "Settings",
    staff: "Staff",
    roles: "Roles",
    audit: "Audit",
    settings: "Overview",
  };
  const photoUri =
    selectedPhotoUri === null
      ? accountPhotoUri
      : selectedPhotoUri || null;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            onRefresh={() => setRefreshKey((key) => key + 1)}
            refreshing={loading}
            tintColor={COLORS.accent}
          />
        }
      >
        <Pressable accessibilityRole="button" onPress={onBack} style={styles.backButton}>
          <Text style={styles.backText}>‹ Staff workspace</Text>
        </Pressable>
        <Text style={styles.eyebrow}>SYSTEM</Text>
        <Text style={styles.title}>Staff administration</Text>
        <Text style={styles.subtitle}>
          Manage staff access, review existing roles and permissions, and inspect system activity.
        </Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.tabs}>
            {views.map((target) => (
              <Pressable
                accessibilityRole="button"
                key={target}
                onPress={() => setView(target)}
                style={[styles.tab, view === target && styles.activeTab]}
              >
                <Text style={[styles.tabText, view === target && styles.activeTabText]}>
                  {tabLabels[target]}
                </Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>

        {error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorTitle}>System action could not be completed</Text>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {notice ? (
          <View accessibilityRole="alert" style={styles.noticeCard}>
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}

        {loading && !staff.length && !roles.length && !overview ? (
          <View style={styles.stateCard}>
            <ActivityIndicator color={COLORS.accent} />
            <Text style={styles.secondaryText}>Loading system data…</Text>
          </View>
        ) : null}

        {view === "staff" && canManageStaff ? (
          <>
            <View style={styles.panel}>
              <View style={styles.panelHeading}>
                <Text style={styles.panelTitle}>Staff directory</Text>
                {canManageRoles ? (
                  <ActionButton
                    label={inviteOpen ? "Close invite" : "Invite staff"}
                    onPress={() => setInviteOpen((open) => !open)}
                  />
                ) : null}
              </View>
              {inviteOpen && canManageRoles ? (
                <View style={styles.formCard}>
                  <Text style={styles.formTitle}>Invite staff member</Text>
                  <TextInput
                    autoCapitalize="words"
                    onChangeText={setInviteName}
                    placeholder="Full name"
                    placeholderTextColor={COLORS.muted}
                    style={styles.input}
                    value={inviteName}
                  />
                  <TextInput
                    autoCapitalize="none"
                    keyboardType="email-address"
                    onChangeText={setInviteEmail}
                    placeholder="Email address"
                    placeholderTextColor={COLORS.muted}
                    style={styles.input}
                    value={inviteEmail}
                  />
                  <Text style={styles.sectionLabel}>Assign existing roles</Text>
                  <View style={styles.chipRow}>
                    {roles.map((role) => {
                      const selected = inviteRoleCodes.includes(role.code);
                      return (
                        <Pressable
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected }}
                          key={role.code}
                          onPress={() =>
                            setInviteRoleCodes((current) =>
                              selected
                                ? current.filter((code) => code !== role.code)
                                : [...current, role.code],
                            )
                          }
                          style={[
                            styles.selectableChip,
                            selected && styles.selectedChip,
                          ]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              selected && styles.selectedChipText,
                            ]}
                          >
                            {role.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <ActionButton
                    disabled={
                      saving ||
                      !inviteName.trim() ||
                      !inviteEmail.trim() ||
                      inviteRoleCodes.length === 0
                    }
                    label={saving ? "Sending…" : "Send invitation"}
                    onPress={() => void submitInvite()}
                  />
                </View>
              ) : null}
              {staff.length ? (
                staff.map((member) => (
                  <StaffRow
                    canManageRoles={canManageRoles}
                    key={member.id}
                    member={member}
                    onAction={setPendingAction}
                    roles={roles}
                  />
                ))
              ) : (
                <Text style={styles.secondaryText}>
                  {loading ? "Loading staff…" : "No staff members were returned."}
                </Text>
              )}
              {canManageStaff ? (
                <View style={styles.pagination}>
                  <ActionButton
                    disabled={staffPage <= 1 || loading}
                    label="Previous"
                    onPress={() => setStaffPage((page) => Math.max(1, page - 1))}
                    secondary
                  />
                  <Text style={styles.secondaryText}>
                    Page {staffPage} of {Math.max(1, Math.ceil(staffTotal / 50))}
                  </Text>
                  <ActionButton
                    disabled={
                      loading || staffPage >= Math.ceil(staffTotal / 50)
                    }
                    label="Next"
                    onPress={() =>
                      setStaffPage((page) =>
                        Math.min(Math.ceil(staffTotal / 50), page + 1),
                      )
                    }
                    secondary
                  />
                </View>
              ) : null}
            </View>
          </>
        ) : null}

        {view === "account" ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>My account</Text>
            {account ? (
              <>
                <View style={styles.profileHeader}>
                  <View style={styles.profilePhoto}>
                    {photoUri ? (
                      <Image
                        accessibilityLabel="Staff profile photo"
                        source={{ uri: photoUri }}
                        style={styles.profilePhotoImage}
                      />
                    ) : (
                      <Text style={styles.profileInitials}>
                        {account.fullName
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((part) => part[0] ?? "")
                          .join("")
                          .toUpperCase()}
                      </Text>
                    )}
                  </View>
                  <View style={styles.profilePhotoActions}>
                    <ActionButton
                      label="Choose photo"
                      onPress={() => void chooseProfilePhoto()}
                      secondary
                    />
                    {selectedPhotoUri !== null ? (
                      <ActionButton
                        label="Clear selection"
                        onPress={() => setSelectedPhotoUri(null)}
                        secondary
                      />
                    ) : account.profilePhotoPath ? (
                      <ActionButton
                        label="Remove photo"
                        onPress={() => setSelectedPhotoUri("")}
                        secondary
                      />
                    ) : null}
                  </View>
                </View>

                <View style={styles.accountDetails}>
                  <View style={styles.accountDetail}>
                    <Text style={styles.sectionLabel}>Full name</Text>
                    <TextInput
                      autoCapitalize="words"
                      maxLength={120}
                      onChangeText={setAccountNameDraft}
                      placeholder="Full name"
                      placeholderTextColor={COLORS.muted}
                      style={styles.input}
                      value={accountNameDraft}
                    />
                  </View>
                  <View style={styles.accountDetail}>
                    <Text style={styles.sectionLabel}>Email</Text>
                    <TextInput
                      editable={false}
                      style={[styles.input, styles.readOnlyInput]}
                      value={account.email}
                    />
                    <Text style={styles.secondaryText}>
                      Email changes are disabled. Contact an administrator if this needs to change.
                    </Text>
                  </View>
                  <View style={styles.accountDetail}>
                    <Text style={styles.sectionLabel}>Staff ID</Text>
                    <Text selectable style={styles.accountValue}>
                      {account.staffId}
                    </Text>
                  </View>
                  <View style={styles.accountDetail}>
                    <Text style={styles.sectionLabel}>Account status</Text>
                    <Text style={styles.status}>{account.status}</Text>
                  </View>
                  <View style={styles.accountDetail}>
                    <Text style={styles.sectionLabel}>Department</Text>
                    <Text style={styles.accountValue}>{account.department}</Text>
                  </View>
                  <View style={styles.accountDetail}>
                    <Text style={styles.sectionLabel}>Last login</Text>
                    <Text style={styles.accountValue}>
                      {account.lastLoginAt
                        ? formatAuditTimestamp(account.lastLoginAt)
                        : "No recorded login"}
                    </Text>
                  </View>
                  <View style={styles.accountDetail}>
                    <Text style={styles.sectionLabel}>Staff availability</Text>
                    <View style={styles.chipRow}>
                      {(["available", "busy", "away", "offline"] as const).map(
                        (availability) => (
                          <Pressable
                            accessibilityRole="button"
                            disabled={availabilitySaving}
                            key={availability}
                            onPress={() => void saveAvailability(availability)}
                            style={[
                              styles.selectableChip,
                              account.availability === availability &&
                                styles.selectedChip,
                            ]}
                          >
                            <Text
                              style={[
                                styles.chipText,
                                account.availability === availability &&
                                  styles.selectedChipText,
                              ]}
                            >
                              {availability}
                            </Text>
                          </Pressable>
                        ),
                      )}
                    </View>
                  </View>
                  <View style={styles.accountDetail}>
                    <Text style={styles.sectionLabel}>Assigned role</Text>
                    <View style={styles.chipRow}>
                      {account.roles.length ? (
                        account.roles.map((role) => (
                          <View key={role.code} style={styles.chip}>
                            <Text style={styles.chipText}>{role.name}</Text>
                          </View>
                        ))
                      ) : (
                        <Text style={styles.secondaryText}>
                          No active role is assigned.
                        </Text>
                      )}
                    </View>
                  </View>
                  <View style={styles.accountDetail}>
                    <Text style={styles.sectionLabel}>Your permissions</Text>
                    <Text style={styles.secondaryText}>
                      Read-only permissions granted by your assigned roles. They cannot be changed from Settings.
                    </Text>
                    <View style={styles.chipRow}>
                      {account.permissions.length ? (
                        account.permissions.map((permission) => (
                          <View key={permission.code} style={styles.chip}>
                            <Text style={styles.chipText}>
                              {permission.code}
                            </Text>
                          </View>
                        ))
                      ) : (
                        <Text style={styles.secondaryText}>
                          No permissions are assigned.
                        </Text>
                      )}
                    </View>
                  </View>
                </View>
                <ActionButton
                  disabled={accountSaving || !accountNameDraft.trim()}
                  label={accountSaving ? "Saving…" : "Update personal details"}
                  onPress={() => void saveAccountDetails()}
                />
              </>
            ) : (
              <Text style={styles.secondaryText}>
                {loading ? "Loading your account…" : "Your staff account could not be loaded."}
              </Text>
            )}
          </View>
        ) : null}

        {view === "account" ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Change password</Text>
            <Text style={styles.secondaryText}>
              Confirm your current password before setting a new one.
            </Text>
            <TextInput
              autoCapitalize="none"
              onChangeText={setCurrentPassword}
              placeholder="Current password"
              placeholderTextColor={COLORS.muted}
              secureTextEntry
              style={styles.input}
              value={currentPassword}
            />
            <TextInput
              autoCapitalize="none"
              onChangeText={setNewPassword}
              placeholder="New password (at least 8 characters)"
              placeholderTextColor={COLORS.muted}
              secureTextEntry
              style={styles.input}
              value={newPassword}
            />
            <TextInput
              autoCapitalize="none"
              onChangeText={setConfirmPassword}
              placeholder="Confirm new password"
              placeholderTextColor={COLORS.muted}
              secureTextEntry
              style={styles.input}
              value={confirmPassword}
            />
            <ActionButton
              disabled={
                passwordSaving ||
                !currentPassword ||
                newPassword.length < 8 ||
                newPassword !== confirmPassword
              }
              label={passwordSaving ? "Updating…" : "Change password"}
              onPress={() => void savePassword()}
            />
          </View>
        ) : null}

        {view === "account" ? (
          <>
            <StaffSecuritySettings />
            <StaffNotificationsSettings />
            <StaffHelpSupportSettings
              canOpenSupport={canOpenSupport}
              onOpenSupport={onOpenSupport}
            />
          </>
        ) : null}

        {view === "roles" && canManageRoles ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Existing roles & permissions</Text>
            <Text style={styles.secondaryText}>
              Role definitions and permission grants are read-only. You can assign or revoke existing roles from Staff Management.
            </Text>
            {roles.map((role) => (
              <View key={role.code} style={styles.roleCard}>
                <View style={styles.memberHeader}>
                  <Text style={styles.memberName}>{role.name}</Text>
                  <Text style={styles.status}>{role.assignedStaffCount} staff</Text>
                </View>
                <Text style={styles.secondaryText}>{role.description}</Text>
                <View style={styles.chipRow}>
                  {role.permissions.map((permission) => (
                    <View key={permission.code} style={styles.chip}>
                      <Text style={styles.chipText}>{permission.code}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {view === "audit" && canViewAudit ? (
          <View style={styles.panel}>
            <View style={styles.panelHeading}>
              <Text style={styles.panelTitle}>
                {showAllAudit ? "All audit events" : "Recent audit events"}
              </Text>
              <ActionButton
                label={showAllAudit ? "Recent events" : "View all"}
                onPress={() => {
                  setAuditPage(0);
                  setShowAllAudit((current) => !current);
                }}
                secondary
              />
            </View>
            <Text style={styles.secondaryText}>
              Administrative events, newest first.
            </Text>
            {auditLoading || (loading && auditEvents.length === 0) ? (
              <Text style={styles.secondaryText}>Loading audit events…</Text>
            ) : auditEvents.length ? (
              auditEvents.map((event) => (
                <View key={event.id} style={styles.auditEventRow}>
                  <View style={styles.memberCopy}>
                    <Text style={styles.memberName}>
                      {event.action.replaceAll("_", " ").replace(/\./g, " · ")}
                    </Text>
                    <Text style={styles.memberEmail}>
                      {formatAuditTimestamp(event.createdAt)}
                    </Text>
                  </View>
                  {event.targetUserId ? (
                    <Text style={styles.secondaryText}>Member-related</Text>
                  ) : null}
                </View>
              ))
            ) : (
              <Text style={styles.secondaryText}>
                No audit events are available.
              </Text>
            )}
            {showAllAudit ? (
              <View style={styles.pagination}>
                <ActionButton
                  disabled={auditPage === 0 || auditLoading}
                  label="Previous"
                  onPress={() =>
                    setAuditPage((page) => Math.max(0, page - 1))
                  }
                  secondary
                />
                <Text style={styles.secondaryText}>Page {auditPage + 1}</Text>
                <ActionButton
                  disabled={!auditHasMore || auditLoading}
                  label="Next"
                  onPress={() => setAuditPage((page) => page + 1)}
                  secondary
                />
              </View>
            ) : null}
          </View>
        ) : null}

        {view === "settings" && canManageSystem ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Read-only system overview</Text>
            {overview ? (
              <>
                <OverviewStat label="Active staff" value={overview.staff.active} />
                <OverviewStat label="Invited staff" value={overview.staff.invited} />
                <OverviewStat label="Suspended staff" value={overview.staff.suspended} />
                <OverviewStat label="Disabled staff" value={overview.staff.disabled} />
                <OverviewStat label="Roles" value={overview.roleCount} />
                <OverviewStat label="Permissions" value={overview.permissionCount} />
                <OverviewStat
                  label="Invitations per hour"
                  value={overview.invitationLimitPerHour}
                />
                <Text style={styles.secondaryText}>
                  Latest audit event: {overview.latestAuditEventAt ?? "None recorded"}
                </Text>
              </>
            ) : (
              <Text style={styles.secondaryText}>
                {loading ? "Loading overview…" : "System overview is unavailable."}
              </Text>
            )}
            <Text style={styles.secondaryText}>
              Application settings are read-only and cannot be changed here.
            </Text>
          </View>
        ) : null}
      </ScrollView>

      <Modal
        animationType="fade"
        onRequestClose={() => setPendingAction(null)}
        transparent
        visible={pendingAction !== null}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.panelTitle}>Confirm staff change</Text>
            <Text style={styles.secondaryText}>
              A reason of at least 3 characters is required and will be recorded in the audit log.
            </Text>
            <TextInput
              maxLength={500}
              multiline
              onChangeText={setReason}
              placeholder="Reason"
              placeholderTextColor={COLORS.muted}
              style={[styles.input, styles.reasonInput]}
              value={reason}
            />
            <View style={styles.actionsRow}>
              <ActionButton
                disabled={saving || reason.trim().length < 3}
                label={saving ? "Saving…" : "Confirm"}
                onPress={() => void submitAction()}
              />
              <ActionButton
                label="Cancel"
                onPress={() => {
                  setPendingAction(null);
                  setReason("");
                }}
                secondary
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function OverviewStat({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.statRow}>
      <Text style={styles.secondaryText}>{label}</Text>
      <Text style={styles.memberName}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  content: {
    width: "100%",
    maxWidth: STAFF_LAYOUT.contentMaxWidth,
    alignSelf: "center",
    paddingHorizontal: STAFF_LAYOUT.pagePadding,
    paddingTop: 16,
    paddingBottom: STAFF_LAYOUT.pageBottomPadding,
    gap: 14,
  },
  backButton: { alignSelf: "flex-start", paddingVertical: 8, paddingRight: 12 },
  backText: { color: COLORS.accent, fontSize: 13, fontWeight: "700" },
  eyebrow: { color: COLORS.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1.5 },
  title: { color: COLORS.text, fontSize: 27, fontWeight: "800" },
  subtitle: { color: COLORS.muted, fontSize: 13, lineHeight: 20 },
  tabScrollView: { flexGrow: 0 },
  tabScrollContent: { alignItems: "flex-start" },
  tabs: { flexDirection: "row", alignItems: "flex-start", gap: 7 },
  tab: {
    minHeight: 42,
    alignSelf: "flex-start",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 13,
    backgroundColor: COLORS.card,
  },
  activeTab: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  tabText: { color: COLORS.muted, fontSize: 12, fontWeight: "700" },
  activeTabText: { color: COLORS.background },
  panel: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: STAFF_LAYOUT.cardRadius,
    padding: 14,
    gap: 12,
  },
  panelHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  panelTitle: { color: COLORS.text, fontSize: 15, fontWeight: "800" },
  accountName: { color: COLORS.text, fontSize: 18, fontWeight: "800" },
  profileHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 6,
  },
  profilePhoto: {
    width: 82,
    height: 82,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: 41,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.cardRaised,
  },
  profilePhotoImage: { width: "100%", height: "100%" },
  profileInitials: { color: COLORS.accent, fontSize: 24, fontWeight: "800" },
  profilePhotoActions: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  accountDetails: { gap: 12 },
  accountDetail: { gap: 6 },
  accountValue: { color: COLORS.text, fontSize: 12 },
  readOnlyInput: { opacity: 0.7 },
  memberRow: { borderTopColor: COLORS.border, borderTopWidth: 1, paddingTop: 13, gap: 9 },
  auditEventRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
    paddingTop: 11,
  },
  memberHeader: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  memberCopy: { flex: 1, gap: 3 },
  memberName: { color: COLORS.text, fontSize: 13, fontWeight: "800" },
  memberEmail: { color: COLORS.muted, fontSize: 11 },
  status: { color: COLORS.accent, fontSize: 10, fontWeight: "800", textTransform: "capitalize" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { backgroundColor: COLORS.cardRaised, borderRadius: 9, paddingHorizontal: 8, paddingVertical: 6 },
  chipText: { color: COLORS.text, fontSize: 10 },
  selectableChip: {
    backgroundColor: COLORS.cardRaised,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  selectedChip: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  selectedChipText: { color: COLORS.background, fontWeight: "700" },
  secondaryText: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  actionsRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 7 },
  roleActionRow: { gap: 8 },
  actionButton: {
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  actionButtonText: { color: COLORS.background, fontSize: 11, fontWeight: "800" },
  disabledButton: { opacity: 0.45 },
  secondaryButton: { backgroundColor: COLORS.cardRaised, borderWidth: 1, borderColor: COLORS.border },
  secondaryButtonText: { color: COLORS.text },
  formCard: { backgroundColor: COLORS.cardRaised, borderRadius: 12, padding: 12, gap: 9 },
  formTitle: { color: COLORS.text, fontSize: 13, fontWeight: "800" },
  sectionLabel: { color: COLORS.muted, fontSize: 10, fontWeight: "800" },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    color: COLORS.text,
    backgroundColor: COLORS.card,
    fontSize: 12,
  },
  roleCard: { borderTopColor: COLORS.border, borderTopWidth: 1, paddingTop: 12, gap: 8 },
  statRow: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomColor: COLORS.border,
    borderBottomWidth: 1,
  },
  pagination: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
    paddingTop: 10,
  },
  stateCard: {
    alignItems: "center",
    gap: 9,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 14,
    backgroundColor: COLORS.card,
    padding: 20,
  },
  errorCard: {
    borderColor: COLORS.alert,
    borderWidth: 1,
    borderRadius: 13,
    backgroundColor: COLORS.card,
    padding: 12,
    gap: 5,
  },
  noticeCard: {
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 12,
    backgroundColor: COLORS.cardRaised,
    padding: 11,
  },
  noticeText: { color: COLORS.text, fontSize: 11, fontWeight: "700" },
  errorTitle: { color: COLORS.text, fontSize: 12, fontWeight: "800" },
  errorText: { color: COLORS.muted, fontSize: 11, lineHeight: 16 },
  modalBackdrop: {
    flex: 1,
    justifyContent: "center",
    padding: 20,
    backgroundColor: "rgba(0,0,0,0.65)",
  },
  modalCard: {
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: 18,
    backgroundColor: COLORS.card,
    padding: 16,
    gap: 12,
  },
  reasonInput: { minHeight: 90, textAlignVertical: "top" },
});
