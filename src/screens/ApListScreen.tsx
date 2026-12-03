import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  TouchableOpacity,
  Alert,
  TextInput,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ApScreenProps } from "../types/navigation";
import financialDocumentService from "../services/financialDocument.service";
import companyService from "../services/company.service";
import type {
  ApprovalStatus,
  FinancialDocumentListItem,
  FinancialDocumentStats,
} from "../types/models";
import ApDocumentRow from "../components/ApDocumentRow";
import EmptyState from "../components/EmptyState";
import Screen from "../components/Screen";
import PageHeader from "../components/PageHeader";
import { apiErrorMessage } from "../utils/errors";
import { useRbac } from "../hooks/useRbac";
import useTaxRegime from "../hooks/useTaxRegime";
import { isProcessingRow, purchaseApprovalRequired } from "../utils/approval";
import { mergeUniqueById } from "../utils/lists";
import { radius, space, useAppTheme, useThemedStyles, type ThemeTokens } from "../theme";

export default function ApListScreen({ navigation }: ApScreenProps) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  const { canViewAp, canReadDocumentProcessor, loading: rbacLoading } = useRbac();
  // Rows show amounts in the books currency: re-render once the tax regime has loaded.
  useTaxRegime();
  const [documents, setDocuments] = useState<FinancialDocumentListItem[]>([]);
  const [stats, setStats] = useState<FinancialDocumentStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [search, setSearch] = useState("");
  const [approvalStatus, setApprovalStatus] = useState<ApprovalStatus | undefined>();
  const [approvalOff, setApprovalOff] = useState(false);
  const searchRef = useRef(search);
  const fetchGen = useRef(0);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    searchRef.current = search;
  }, [search]);

  // The approval switch, read once per visit rather than with every search or filter.
  useEffect(() => {
    let active = true;
    void companyService.getCurrent().then((company) => {
      if (active && company) {
        setApprovalOff(!purchaseApprovalRequired(company));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const loadDocuments = useCallback(
    async (pageNum = 1, replace = false, query = searchRef.current) => {
      if (rbacLoading || !canViewAp) {
        return;
      }
      const isReplace = replace || pageNum === 1;
      if (isReplace) {
        fetchGen.current += 1;
      }
      const gen = fetchGen.current;
      try {
        const [list, listStats] = await Promise.all([
          financialDocumentService.listApDocuments({
            page: pageNum,
            search: query.trim() || undefined,
            approval_status: approvalStatus,
          }),
          pageNum === 1 ? financialDocumentService.getApStats() : Promise.resolve(null),
        ]);
        if (gen !== fetchGen.current) {
          return;
        }
        setDocuments((prev) => mergeUniqueById(prev, list.results, replace || pageNum === 1));
        setHasMore(Boolean(list.next));
        setPage(pageNum);
        if (listStats) {
          setStats(listStats);
        }
      } catch (error: unknown) {
        if (gen !== fetchGen.current) {
          return;
        }
        Alert.alert("Could not load documents", apiErrorMessage(error));
      } finally {
        if (gen !== fetchGen.current) {
          return;
        }
        loadingMoreRef.current = false;
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [approvalStatus, canViewAp, rbacLoading]
  );

  useEffect(() => {
    if (rbacLoading || !canViewAp) {
      return;
    }
    void loadDocuments(1, true);
  }, [canViewAp, loadDocuments, rbacLoading]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadDocuments(1, true);
  }, [loadDocuments]);

  const applyStatus = (next: ApprovalStatus | undefined) => {
    if (approvalStatus === next) {
      return;
    }
    setPage(1);
    setLoading(true);
    setApprovalStatus(next);
  };

  const openItem = (item: FinancialDocumentListItem) => {
    if (isProcessingRow(item)) {
      navigation.navigate("DocumentDetail", { documentId: item.id });
      return;
    }
    navigation.navigate("ApDocument", { documentId: item.id });
  };

  if (rbacLoading) {
    return (
      <Screen edges={[]}>
        <PageHeader
          title="Documents"
          subtitle="Processed Documents list"
          icon="documents-outline"
        />
        <View style={styles.overlay}>
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      </Screen>
    );
  }

  if (!canViewAp) {
    return (
      <Screen edges={[]}>
        <PageHeader
          title="Documents"
          subtitle="Processed Documents list"
          icon="documents-outline"
        />
        <EmptyState
          icon="lock-closed-outline"
          title="Documents are not available"
          hint="Your role cannot view documents in this workspace."
        />
      </Screen>
    );
  }

  return (
    <Screen edges={[]}>
      <PageHeader
        title="Documents"
        subtitle="Processed Documents list"
        icon="documents-outline"
        supportingIcon={canReadDocumentProcessor ? "file-tray-full-outline" : undefined}
        supportingAccessibilityLabel="Open processing queue"
        onSupportingPress={
          canReadDocumentProcessor ? () => navigation.navigate("Queue") : undefined
        }
        menuActions={[
          {
            key: "refresh",
            label: "Refresh",
            onPress: () => {
              setRefreshing(true);
              void loadDocuments(1, true);
            },
          },
        ]}
      />

      {stats ? (
        <View style={styles.statsRow}>
          <StatChip
            label="Total"
            value={stats.total}
            active={!approvalStatus}
            onPress={() => applyStatus(undefined)}
          />
          <StatChip
            label={approvalOff ? "Drafts" : "Pending"}
            value={stats.pending}
            active={approvalStatus === "pending"}
            onPress={() => applyStatus("pending")}
          />
          <StatChip
            label="Approved"
            value={stats.approved}
            active={approvalStatus === "approved"}
            onPress={() => applyStatus("approved")}
          />
          <StatChip
            label="Rejected"
            value={stats.rejected}
            accent={stats.rejected > 0}
            active={approvalStatus === "rejected"}
            onPress={() => applyStatus("rejected")}
          />
        </View>
      ) : null}

      <View style={styles.searchRow}>
        <Ionicons name="search" size={16} color={colors.textMuted} />
        <TextInput
          style={styles.search}
          placeholder="Search vendor or invoice"
          placeholderTextColor={colors.textPlaceholder}
          value={search}
          onChangeText={setSearch}
          returnKeyType="search"
          onSubmitEditing={() => {
            searchRef.current = search;
            setPage(1);
            setLoading(true);
            void loadDocuments(1, true, search);
          }}
        />
      </View>

      <FlatList
        data={documents}
        renderItem={({ item }) => (
          <ApDocumentRow item={item} approvalOff={approvalOff} onPress={() => openItem(item)} />
        )}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        onEndReached={() => {
          if (loading || loadingMoreRef.current || refreshing || !hasMore) {
            return;
          }
          loadingMoreRef.current = true;
          setLoadingMore(true);
          void loadDocuments(page + 1);
        }}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator style={styles.loadingMore} /> : null}
        ListEmptyComponent={
          !loading ? (
            <EmptyState
              icon="receipt-outline"
              title="No documents yet"
              hint="Capture a receipt or upload a PDF. Processed amounts appear here after OCR."
            />
          ) : null
        }
      />

      {loading ? (
        <View style={styles.overlay}>
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      ) : null}
    </Screen>
  );
}

function StatChip({
  label,
  value,
  accent,
  active,
  onPress,
}: {
  label: string;
  value: number;
  accent?: boolean;
  active?: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useThemedStyles(createStyles);
  return (
    <TouchableOpacity
      style={[styles.statChip, active && styles.statChipActive]}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(active) }}
    >
      <Text
        style={[
          styles.statValue,
          accent && { color: colors.danger },
          active && styles.statValueActive,
        ]}
      >
        {value}
      </Text>
      <Text style={[styles.statLabel, active && styles.statLabelActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function createStyles({ colors, type }: ThemeTokens) {
  return {
    statsRow: {
      flexDirection: "row",
      paddingHorizontal: space.lg,
      paddingTop: space.md,
      gap: space.sm,
    },
    statChip: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 10,
      alignItems: "center",
    },
    statChipActive: {
      backgroundColor: colors.brandSoft,
      borderColor: colors.brand,
    },
    statValue: {
      ...type.heading,
      color: colors.text,
    },
    statValueActive: {
      color: colors.brand,
    },
    statLabel: {
      ...type.overline,
      color: colors.textSecondary,
      marginTop: 2,
    },
    statLabelActive: {
      color: colors.brand,
    },
    searchRow: {
      marginHorizontal: space.lg,
      marginTop: space.md,
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    search: {
      ...type.input,
      flex: 1,
      paddingVertical: 10,
    },
    list: {
      paddingHorizontal: space.lg,
      paddingTop: space.md,
      paddingBottom: space.xxxl,
    },
    overlay: {
      ...StyleSheet.absoluteFill,
      backgroundColor: colors.overlay,
      justifyContent: "center",
      alignItems: "center",
    },
    loadingMore: {
      marginVertical: space.lg,
    },
  };
}
