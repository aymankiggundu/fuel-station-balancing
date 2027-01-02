import { useEffect, useState } from "react";
import {
  amount,
  DENOMINATIONS,
  managerCashTotal,
  money,
  shiftTotals,
  staffTotals,
} from "../shared/balancing.js";
import {
  closeShift,
  loadProfile,
  loadUsers,
  loadState,
  saveState,
  signIn,
  signOut,
  signUp,
  startShift,
  updateArchivedShift,
} from "./services/api.js";
import {
  createShiftReportRows,
  downloadShiftReportCsv,
} from "./services/shiftReportCsv.js";
import { parseFuelCardCsv } from "./services/fuelCardImport.js";
import MeterWorkspace from "./components/MeterWorkspace.jsx";
import "./App.css";
import "./Accessibility.css";

const PAYMENT_METHODS = ["AirtelPay", "MoMoPay", "Visa", "Other"];
const newId = (prefix) => `${prefix}-${crypto.randomUUID()}`;
const TODAY = new Date().toISOString().slice(0, 10);
const assignedStaffForGroup = (state, groupId) => {
  const group = state.pumpGroups.find((item) => item.id === groupId);
  if (group?.staffId) return group.staffId;
  const rows = state.meterRows.filter((row) => row.groupId === groupId);
  return rows.length &&
    rows.every((row) => row.staffId && row.staffId === rows[0].staffId)
    ? rows[0].staffId
    : "";
};

function App() {
  const [data, setData] = useState(null);
  const [appUsers, setAppUsers] = useState([]);
  const [profile, setProfile] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [authMode, setAuthMode] = useState("signin");
  const [authForm, setAuthForm] = useState({
    name: "",
    email: "",
    password: "",
    siteLocation: "",
  });
  const [authBusy, setAuthBusy] = useState(false);
  const [activeStaffId, setActiveStaffId] = useState("sarah");
  const [activeView, setActiveView] = useState("close");
  const [transactionSearch, setTransactionSearch] = useState("");
  const [transactionProvider, setTransactionProvider] =
    useState("All providers");
  const [newTransaction, setNewTransaction] = useState({
    id: "",
    provider: "AirtelPay",
    amount: "",
  });
  const [lookupResult, setLookupResult] = useState(null);
  const [archiveDraft, setArchiveDraft] = useState(null);
  const [archiveEditing, setArchiveEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [saveStatus, setSaveStatus] = useState("Loading station data");
  const [startDialog, setStartDialog] = useState(false);
  const [nextShift, setNextShift] = useState({
    name: "Morning shift",
    date: TODAY,
  });

  useEffect(() => {
    let active = true;
    loadProfile()
      .then(({ profile: userProfile }) => {
        if (!active) return null;
        if (!userProfile) {
          setAuthChecked(true);
          setProfile(null);
          return null;
        }
        setProfile(userProfile);
        return Promise.all([loadState(), loadUsers()]);
      })
      .then((result) => {
        if (!active || !result) return;
        const [state, usersResult] = result;
        setData(state);
        setAppUsers(usersResult.users ?? []);
        setAuthChecked(true);
        setSaveStatus("Saved to station server");
        setError("");
      })
      .catch((loadError) => {
        if (!active) return;
        setAuthChecked(true);
        if (loadError.status === 401) {
          setProfile(null);
          setError("");
        } else {
          setError(
            `Could not connect to the station server: ${loadError.message}`,
          );
          setSaveStatus("Server unavailable");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!data || data.shift.status !== "open") return undefined;
    const timer = setTimeout(() => {
      setSaveStatus("Saving changes");
      saveState(data)
        .then(() => {
          setSaveStatus("Saved to station server");
          setError("");
        })
        .catch((saveError) => {
          setSaveStatus("Save failed");
          setError(
            `Could not save to the station server: ${saveError.message}`,
          );
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [data]);

  const selectedStaff =
    data?.staff.find((person) => person.id === activeStaffId) ?? data?.staff[0];
  const totals =
    data && selectedStaff ? staffTotals(selectedStaff, data) : null;
  const summary = data ? shiftTotals(data) : null;
  const managerCash = data ? managerCashTotal(data) : { denominationCount: 0, expressionCount: 0, counted: 0, hasCounted: false };
  const managerVariance = summary
    ? Math.round(managerCash.hasCounted ? managerCash.counted : summary.counted) - Math.round(summary.demanded)
    : 0;
  const managerHasCashCounts =
    summary?.staff.some((person) => person.hasCounted) ?? false;
  const pageName = {
    close: "Shift close-out",
    transactions: "Cashless register",
    fuel: "Fuel card sales",
    history: "Shift history",
  }[activeView];

  const handleAuthSubmit = async (event) => {
    event.preventDefault();
    setAuthBusy(true);
    setError("");
    try {
      const result =
        authMode === "signup"
          ? await signUp(authForm)
          : await signIn({
              email: authForm.email,
              password: authForm.password,
            });
      const state = await loadState();
      setProfile(result.profile);
      setData(state);
      setActiveStaffId(state.staff[0]?.id ?? "");
      setActiveView("close");
      setArchiveDraft(null);
      setArchiveEditing(false);
      setTransactionSearch("");
      setTransactionProvider("All providers");
      setLookupResult(null);
      setAuthChecked(true);
      setSaveStatus("Saved to station server");
    } catch (authError) {
      setError(authError.message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      setProfile(null);
      setData(null);
      setActiveView("close");
      setArchiveDraft(null);
      setArchiveEditing(false);
      setTransactionSearch("");
      setTransactionProvider("All providers");
      setLookupResult(null);
      setError("");
    } catch (signOutError) {
      setError(`Could not sign out: ${signOutError.message}`);
    }
  };

  const updateStaff = (staffId, updater) =>
    setData((current) => ({
      ...current,
      staff: current.staff.map((person) =>
        person.id === staffId ? updater(person) : person,
      ),
    }));
  const assignCardUser = (userId, staffId) =>
    setData((current) => ({
      ...current,
      shift: {
        ...current.shift,
        cardAssignments: {
          ...(current.shift.cardAssignments ?? {}),
          [userId]: staffId,
        },
      },
    }));
  const updateSelectedStaff = (updater) =>
    selectedStaff && updateStaff(selectedStaff.id, updater);
  const updateLine = (collection, id, key, value) =>
    updateSelectedStaff((person) => ({
      ...person,
      [collection]: person[collection].map((item) =>
        item.id === id ? { ...item, [key]: value } : item,
      ),
    }));
  const addLine = (collection, item) =>
    updateSelectedStaff((person) => ({
      ...person,
      [collection]: [...person[collection], item],
    }));
  const removeLine = (collection, id) =>
    updateSelectedStaff((person) => ({
      ...person,
      [collection]: person[collection].filter((item) => item.id !== id),
    }));

  const updateMeterRow = (id, key, value) =>
    setData((current) => {
      const targetStaffId =
        key === "groupId" ? assignedStaffForGroup(current, value) : "";
      return {
        ...current,
        meterRows: current.meterRows.map((row) =>
          row.id === id
            ? {
                ...row,
                [key]: value,
                ...(targetStaffId ? { staffId: targetStaffId } : {}),
              }
            : row,
        ),
      };
    });
  const assignPumpGroup = (groupId, staffId) =>
    setData((current) => ({
      ...current,
      pumpGroups: current.pumpGroups.map((group) =>
        group.id === groupId ? { ...group, staffId } : group,
      ),
      meterRows: current.meterRows.map((row) =>
        row.groupId === groupId ? { ...row, staffId } : row,
      ),
    }));
  const addMeter = () =>
    setData((current) => {
      let group = current.pumpGroups[0];
      let pumpGroups = current.pumpGroups;
      if (!group) {
        group = { id: newId("pump"), label: "Pump 01" };
        pumpGroups = [group];
      }
      const nextNumber = current.meterRows.length + 1;
      return {
        ...current,
        pumpGroups,
        meterRows: [
          ...current.meterRows,
          {
            id: newId("nozzle"),
            label: `Nozzle ${nextNumber}`,
            groupId: group.id,
            product: "PMS",
            opening: "0",
            closing: "0",
            price: "5600",
            staffId: assignedStaffForGroup(current, group.id),
          },
        ],
      };
    });
  const addPumpGroup = () =>
    setData((current) => {
      const number = current.pumpGroups.length + 1;
      const group = {
        id: newId("pump"),
        label: `Pump ${String(number).padStart(2, "0")}`,
        staffId: "",
      };
      return { ...current, pumpGroups: [...current.pumpGroups, group] };
    });
  const restoreAttendant = (attendantId) => {
    setData((current) => {
      const archived = (current.staffArchive ?? []).find((person) => person.id === attendantId)
      if (!archived || current.staff.some((person) => person.id === attendantId)) return current
      return {
        ...current,
        staffArchive: (current.staffArchive ?? []).filter((person) => person.id !== attendantId),
        staff: [...current.staff, archived],
      }
    })
    setActiveStaffId(attendantId)
  }

  const removeAttendant = (attendantId) => {
    const attendant = data.staff.find((person) => person.id === attendantId)
    if (!attendant) return
    if (!window.confirm(`Remove ${attendant.name} from the active roster? Previous balanced shifts will keep this attendant in their records.`)) return
    setData((current) => ({
      ...current,
      staffArchive: [...(current.staffArchive ?? []), attendant],
      staff: current.staff.filter((person) => person.id !== attendantId),
      meterRows: current.meterRows.map((row) => row.staffId === attendantId ? { ...row, staffId: "" } : row),
      pumpGroups: current.pumpGroups.map((group) => group.staffId === attendantId ? { ...group, staffId: "" } : group),
      transactions: current.transactions.map((transaction) => transaction.staffId === attendantId ? { ...transaction, staffId: "", status: "available" } : transaction),
    }))
    setActiveStaffId((currentId) => currentId === attendantId ? data.staff.find((person) => person.id !== attendantId)?.id ?? "" : currentId)
  }

  const removeMeter = (id) =>
    setData((current) => ({
      ...current,
      meterRows: current.meterRows.filter((row) => row.id !== id),
    }));

  const handleCloseShift = async () => {
    if (
      !window.confirm(
        `Close ${data.shift.name}? This records the shift and prevents further edits.`,
      )
    )
      return;
    try {
      setSaveStatus("Saving close-out");
      await saveState(data);
      const closed = await closeShift();
      setData(closed);
      setSaveStatus("Shift closed");
      setNotice(
        `${closed.shift.name} is closed and recorded in shift history.`,
      );
      setError("");
    } catch (closeError) {
      setError(`Could not close the shift: ${closeError.message}`);
      setSaveStatus("Close failed");
    }
  };

  const handleStartShift = async (event) => {
    event.preventDefault();
    try {
      const opened = await startShift(nextShift);
      setData(opened);
      setActiveStaffId(opened.staff[0]?.id ?? "");
      setStartDialog(false);
      setActiveView("close");
      setSaveStatus("New shift started");
      setNotice(
        `Started ${opened.shift.name}. Previous closing meters are now the opening readings.`,
      );
      setError("");
    } catch (startError) {
      setError(`Could not start the shift: ${startError.message}`);
    }
  };

  const handleExportReport = (report) => {
    downloadShiftReportCsv({
      ...report,
      station: { ...report.station, name: profile.siteLocation },
    });
    setNotice(
      `Downloaded the detailed CSV report for ${report.shift?.name ?? report.name}.`,
    );
  };

  const handleExportWorkbook = async (report) => {
    try {
      const { downloadShiftReportWorkbook } = await import(
        "./services/shiftReportWorkbook.js"
      );
      await downloadShiftReportWorkbook({
        ...report,
        station: { ...report.station, name: profile.siteLocation },
      });
      setNotice(
        `Downloaded the multi-sheet report for ${report.shift?.name ?? report.name}.`,
      );
    } catch (exportError) {
      setError(`Could not create the Excel report: ${exportError.message}`);
    }
  };

  const handleDownloadFuelTemplate = () => {
    const csv =
      "amount,type,name\r\n850000,sale,Attendant Name\r\n300000,topup,Attendant Name\r\n";
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "shifts-fuel-card-upload-template.csv";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleSaveArchive = async () => {
    if (!archiveDraft) return;
    try {
      const saved = await updateArchivedShift(archiveDraft.id, {
        staff: archiveDraft.staff,
        meterRows: archiveDraft.meterRows,
        pumpGroups: archiveDraft.pumpGroups,
        transactions: archiveDraft.transactions,
      });
      setData(saved);
      setArchiveDraft(saved.history.find((shift) => shift.id === archiveDraft.id));
      setArchiveEditing(false);
      setNotice("Archived shift changes saved.");
      setError("");
    } catch (saveError) {
      setError(`Could not save archived shift: ${saveError.message}`);
    }
  };

  const assignTransaction = (
    transactionId,
    targetStaffId = selectedStaff?.id ?? "",
  ) => {
    setData((current) => {
      const transaction = current.transactions.find(
        (item) => item.id === transactionId,
      );
      if (!transaction) return current;
      return {
        ...current,
        transactions: current.transactions.map((item) =>
          item.id === transactionId
            ? {
                ...item,
                status: targetStaffId ? "assigned" : "available",
                staffId: targetStaffId,
              }
            : item,
        ),
        staff: current.staff.map((person) => {
          const cashless = person.cashless.filter((id) => id !== transactionId);
          return person.id === targetStaffId
            ? { ...person, cashless: [...cashless, transactionId] }
            : { ...person, cashless };
        }),
      };
    });
    setNotice(
      targetStaffId
        ? `${transactionId} assigned to ${data.staff.find((person) => person.id === targetStaffId)?.name}.`
        : `${transactionId} returned to the unassigned register.`,
    );
  };

  const unassignTransaction = (transactionId) =>
    setData((current) => ({
      ...current,
      transactions: current.transactions.map((item) =>
        item.id === transactionId
          ? { ...item, status: "available", staffId: "" }
          : item,
      ),
      staff: current.staff.map((person) => ({
        ...person,
        cashless: person.cashless.filter((id) => id !== transactionId),
      })),
    }));

  const addManualTransaction = (event) => {
    event.preventDefault();
    const id = newTransaction.id.trim();
    if (!id || lookupResult?.status !== "new") {
      setNotice("Search and verify the transaction ID before adding it.");
      return;
    }
    const duplicate = [...data.transactions, ...data.history.flatMap((shift) => shift.transactions)].find(
      (transaction) => transaction.id.trim().toLowerCase() === id.toLowerCase(),
    );
    if (duplicate) {
      setLookupResult({ status: "duplicate", message: "Already on the system. Search the register to see its shift reference." });
      setNotice("That transaction ID is already recorded; it was not added.");
      return;
    }
    const provider =
      newTransaction.provider === "Other"
        ? window.prompt("Enter payment provider name")?.trim()
        : newTransaction.provider;
    if (!provider)
      return setNotice("Enter a provider name to add the transaction.");
    setData((current) => ({
      ...current,
      transactions: [
        ...current.transactions,
        {
          ...newTransaction,
          id,
          provider,
          reference: `•• ${id.slice(-4)}`,
          status: "available",
          staffId: "",
        },
      ],
    }));
    setNewTransaction({ id: "", provider: "AirtelPay", amount: "" });
    setLookupResult(null);
    setNotice("Transaction added to the register.");
  };

  const lookupTransaction = () => {
    const id = newTransaction.id.trim();
    if (!id) {
      setLookupResult({
        status: "invalid",
        message: "Enter the full transaction ID to search.",
      });
      return;
    }
    const normalizedId = id.toLowerCase();
    const currentMatch = data.transactions.find(
      (transaction) => transaction.id.trim().toLowerCase() === normalizedId,
    );
    const archivedMatch = data.history
      .flatMap((shift) =>
        shift.transactions.map((transaction) => ({
          ...transaction,
          shiftName: shift.name,
          shiftDate: shift.date,
        })),
      )
      .find(
        (transaction) => transaction.id.trim().toLowerCase() === normalizedId,
      );
    const match = currentMatch ?? archivedMatch;
    setLookupResult(
      match
        ? {
            status: "duplicate",
            message: `Already on the system${match.shiftName ? ` · ${match.shiftName} (${match.shiftDate})` : ""}.`,
          }
        : {
            status: "new",
            message: "ID not found. Enter the payment details to add it.",
          },
    );
  };

  const importCsv = async (event, kind) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const lines = (await file.text()).trim().split(/\r?\n/);
      const headers =
        lines
          .shift()
          ?.split(",")
          .map((field) =>
            field.trim().replaceAll('"', "").toLowerCase().replaceAll(" ", "_"),
          ) ?? [];
      const rows = lines.map((line) =>
        line.split(",").map((field) => field.trim().replace(/^"|"$/g, "")),
      );
      const valueFor = (row, names) =>
        row[headers.findIndex((header) => names.includes(header))] ?? "";
      if (kind === "transactions") {
        const imported = rows
          .map((row) => ({
            id: valueFor(row, [
              "id",
              "transaction_id",
              "transactionid",
              "reference",
            ]),
            amount: valueFor(row, ["amount", "value"]),
            provider:
              valueFor(row, ["provider", "network", "method"]) || "Other",
          }))
          .filter((item) => item.id && amount(item.amount));
        setData((current) => {
          const known = new Set([
            ...current.transactions.map((item) => item.id.trim().toLowerCase()),
            ...current.history.flatMap((shift) =>
              shift.transactions.map((item) => item.id.trim().toLowerCase()),
            ),
          ]);
          const unique = imported.filter(
            (item) =>
              !known.has(item.id.trim().toLowerCase()) &&
              known.add(item.id.trim().toLowerCase()),
          );
          return {
            ...current,
            transactions: [
              ...current.transactions,
              ...unique.map((item) => ({
                ...item,
                reference: `•• ${item.id.slice(-4)}`,
                status: "available",
                staffId: "",
              })),
            ],
          };
        });
        setNotice(
          `${imported.length} payment rows read; duplicates from this and previous shifts were skipped.`,
        );
      } else {
        const result = parseFuelCardCsv(await file.text(), data.staff, appUsers, data.shift.cardAssignments ?? {});
        setData((current) => ({
          ...current,
          shift: {
            ...current.shift,
            cardSales: String(result.validSales),
            cardTopups: String(result.validTopups),
          },
          staff: current.staff.map((person) => {
            const matches = result.matched.filter((entry) => entry.staffId === person.id);
            const sales = matches.filter((entry) => entry.category === "sales");
            const topups = matches.filter((entry) => entry.category === "topups");
            return matches.length
              ? {
                  ...person,
                  cardSales: sales.length
                    ? String(sales.reduce((sum, entry) => sum + entry.amount, 0))
                    : person.cardSales,
                  cardTopups: topups.length
                    ? String(topups.reduce((sum, entry) => sum + entry.amount, 0))
                    : person.cardTopups,
                }
              : person;
          }),
        }));
        const unmatchedNotice = result.unmatched.length ? ` Unmatched: ${result.unmatched.join(", ")}.` : "";
        const invalidNotice = result.invalidCount ? ` ${result.invalidCount} row(s) skipped due to missing or invalid values.` : "";
        setNotice(`${result.matched.length} fuel card row(s) matched to attendants.${unmatchedNotice}${invalidNotice}`);
      }
    } catch (importError) {
      setError(`Could not read the CSV file: ${importError.message}`);
    }
    event.target.value = "";
  };

  if (!authChecked)
    return (
      <main className="server-state">
        <h1>Connecting to SHIFTS</h1>
        <p>Checking your account and loading station data…</p>
      </main>
    );
  if (!profile)
    return (
      <AuthPage
        mode={authMode}
        setMode={setAuthMode}
        form={authForm}
        setForm={setAuthForm}
        busy={authBusy}
        error={error}
        onSubmit={handleAuthSubmit}
      />
    );
  if (!data)
    return (
      <main className="server-state">
        <h1>{error ? "Station server unavailable" : "Loading station data"}</h1>
        <p>{error || "Loading saved station and shift data…"}</p>
        <button
          className="button button-primary"
          onClick={() => {
            setError("");
            loadState()
              .then(setData)
              .catch((loadError) => setError(loadError.message));
          }}
        >
          Retry connection
        </button>
      </main>
    );

  const allHistoricalTransactions = data.history.flatMap((shift) =>
    shift.transactions.map((transaction) => ({
      ...transaction,
      shiftName: shift.name,
      shiftDate: shift.date,
    })),
  );
  const transactionProviders = [
    ...new Set(
      [...data.transactions, ...allHistoricalTransactions]
        .map((transaction) => transaction.provider)
        .filter(Boolean),
    ),
  ].sort();
  const matchesTransactionSearch = (transaction) =>
    !transactionSearch ||
    `${transaction.id} ${transaction.reference} ${transaction.provider}`
      .toLowerCase()
      .includes(transactionSearch.toLowerCase());
  const matchesProvider = (transaction) =>
    transactionProvider === "All providers" ||
    transaction.provider === transactionProvider;
  const filteredTransactions = data.transactions.filter(
    (transaction) =>
      matchesProvider(transaction) && matchesTransactionSearch(transaction),
  );
  const pastTransactionMatches = allHistoricalTransactions.filter(
    (transaction) =>
      matchesProvider(transaction) && matchesTransactionSearch(transaction),
  );
  const shiftOpen = data.shift.status === "open";

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#home"
          onClick={(event) => {
            event.preventDefault();
            setActiveView("close");
          }}
        >
          <span className="brand-mark">S</span>
          <span>
            SHIFTS<small>STATION CONTROL</small>
          </span>
        </a>
        <div className="station-switch">
          <span className="station-icon">
            {profile.siteLocation.slice(0, 1).toUpperCase()}
          </span>
          <span>
            <b>{profile.siteLocation}</b>
            <small>
              {data.station.code} · {shiftOpen ? "Open" : "Closed"}
            </small>
          </span>
          <span className="chevron">⌄</span>
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav className="side-nav" aria-label="Main navigation">
          <button
            className={activeView === "close" ? "active" : ""}
            onClick={() => setActiveView("close")}
          >
            <span>◫</span>Shift close-out
          </button>
          <button
            className={activeView === "transactions" ? "active" : ""}
            onClick={() => setActiveView("transactions")}
          >
            <span>⇄</span>Cashless register{" "}
            <i>
              {
                data.transactions.filter((item) => item.status === "available")
                  .length
              }
            </i>
          </button>
          <button
            className={activeView === "fuel" ? "active" : ""}
            onClick={() => setActiveView("fuel")}
          >
            <span>▤</span>Fuel card sales
          </button>
          <button
            className={activeView === "history" ? "active" : ""}
            onClick={() => setActiveView("history")}
          >
            <span>◷</span>Shift history
          </button>
        </nav>
        <div className="sidebar-bottom">
          <span className="avatar user-avatar">
            {profile.name
              .split(/\s+/)
              .map((part) => part[0])
              .join("")
              .slice(0, 2)
              .toUpperCase()}
          </span>
          <span className="account-name">
            <b>{profile.name}</b>
            <small>{profile.email}</small>
            <small>{profile.siteLocation}</small>
          </span>
          <button className="signout-button" onClick={handleSignOut}>
            Sign out
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs">
            Operations <span>/</span> {pageName}
          </div>
          <div className="topbar-right">
            <span className="status-indicator">
              <i /> Server connected
            </span>
            <span className="today-date">
              {new Date(`${data.shift.date}T12:00:00`).toLocaleDateString(
                "en-GB",
                {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                },
              )}
            </span>
          </div>
        </header>
        <div className="page-content">
          {error && (
            <div className="error-banner" role="alert">
              {error}
              <button onClick={() => setError("")} aria-label="Dismiss error">
                ×
              </button>
            </div>
          )}
          {notice && (
            <button
              className="notice"
              onClick={() => setNotice("")}
              title="Dismiss"
            >
              {notice}
              <span>×</span>
            </button>
          )}

          {activeView === "close" && (
            <>
              <section className="page-heading">
                <div>
                  <p className="eyebrow">
                    SHIFT MANAGEMENT <span>•</span>{" "}
                    {data.shift.name.toUpperCase()} ·{" "}
                    {shiftOpen ? "OPEN" : "CLOSED"}
                  </p>
                  <h1>{shiftOpen ? "Cash close-out" : "Shift closed"}</h1>
                  <p className="page-subtitle">
                    {shiftOpen
                      ? "Enter all station meter readings, assign attendants, then reconcile each cash count."
                      : "This shift is archived. Start the next one to continue station operations."}
                  </p>
                </div>
                <div className="heading-actions">
                  <label className="date-field">
                    <span>Shift date</span>
                    <input
                      type="date"
                      value={data.shift.date}
                      disabled={!shiftOpen}
                      onChange={(event) =>
                        setData((current) => ({
                          ...current,
                          shift: { ...current.shift, date: event.target.value },
                        }))
                      }
                    />
                  </label>
                  {shiftOpen ? (
                    <button
                      className="button button-primary"
                      onClick={handleCloseShift}
                    >
                      ✓ <span>Close shift</span>
                    </button>
                  ) : (
                    <button
                      className="button button-primary"
                      onClick={() => setStartDialog(true)}
                    >
                      ＋ <span>Start next shift</span>
                    </button>
                  )}
                </div>
              </section>
              <section className="summary-strip" aria-label="Shift summary">
                <SummaryItem
                  icon="↗"
                  tone="green"
                  label="SHIFT SALES"
                  value={money(summary.sales)}
                />
                <SummaryItem
                  icon="◎"
                  tone="amber"
                  label="CASH TO ACCOUNT FOR"
                  value={money(summary.demanded)}
                />
                <SummaryItem
                  icon="♙"
                  tone="blue"
                  label="ATTENDANTS"
                  value={`${data.staff.length} on shift`}
                />
                <SummaryItem
                  icon="≋"
                  tone="coral"
                  label="SHIFT STATUS"
                  value={shiftOpen ? "In progress" : "Closed"}
                />
              </section>
              {shiftOpen && (
                <section
                  className="manager-reconcile panel"
                  aria-label="Manager cash reconciliation"
                >
                  <div>
                    <small>TOTAL CASH RECEIVED</small>
                    <b style={{ display: "block", fontSize: "24px", lineHeight: 1.2, marginTop: "5px" }}>
                      {money(managerCash.counted)}
                    </b>
                  </div>
                  <div>
                    <small>ALL ATTENDANT DEMAND</small>
                    <b>{money(summary.demanded)}</b>
                  </div>
                  <div
                    className={
                      managerVariance > 0
                        ? "manager-excess"
                        : managerVariance < 0
                          ? "manager-short"
                          : "manager-even"
                    }
                    style={{ color: managerHasCashCounts ? managerVariance > 0 ? "#1769aa" : managerVariance < 0 ? "#c43d3d" : undefined : undefined }}
                  >
                    <small>
                      {!managerHasCashCounts
                        ? "CASH VARIANCE"
                        : managerVariance > 0
                          ? "SHIFT EXCESS"
                          : managerVariance < 0
                            ? "SHIFT SHORTAGE"
                            : "SHIFT VARIANCE"}
                    </small>
                    <b>
                      {managerHasCashCounts
                        ? `${managerVariance > 0 ? "+" : managerVariance < 0 ? "−" : ""}${money(Math.abs(managerVariance))}`
                        : "Waiting on cash counts"}
                    </b>
                  </div>
                </section>
              )}
              {shiftOpen && (
                <section className="panel manager-cash-panel" aria-label="General shift cash count">
                  <div className="panel-heading">
                    <div>
                      <h2>General shift cash count</h2>
                      <p>Count every note and/or enter an arithmetic total. Both methods are added together.</p>
                    </div>
                    <span
                      className={`variance-pill ${managerVariance === 0 && managerCash.hasCounted ? "even" : "uneven"}`}
                      style={{ color: managerCash.hasCounted ? managerVariance > 0 ? "#1769aa" : managerVariance < 0 ? "#c43d3d" : undefined : undefined }}
                    >
                      {managerCash.hasCounted ? `${managerVariance > 0 ? "+" : managerVariance < 0 ? "−" : ""}${money(Math.abs(managerVariance))} variance` : "Not counted"}
                    </span>
                  </div>
                  <div className="manager-cash-layout">
                    <div className="denomination-grid">
                      {DENOMINATIONS.map((denomination) => (
                        <label className="denomination-row" key={denomination}>
                          <span>UGX {denomination.toLocaleString("en-UG")}</span>
                          <span>×</span>
                          <input
                            aria-label={`General ${denomination} shilling notes`}
                            inputMode="decimal"
                            placeholder="0"
                            value={data.shift.managerCash?.denominations?.[denomination] ?? ""}
                            onChange={(event) => setData((current) => ({
                              ...current,
                              shift: {
                                ...current.shift,
                                managerCash: {
                                  ...current.shift.managerCash,
                                  denominations: {
                                    ...current.shift.managerCash?.denominations,
                                    [denomination]: event.target.value,
                                  },
                                },
                              },
                            }))}
                          />
                          <b>{money(denomination * amount(data.shift.managerCash?.denominations?.[denomination])).replace("UGX ", "")}</b>
                        </label>
                      ))}
                    </div>
                    <div className="manager-cash-expression">
                      <label htmlFor="manager-cash-expression">OTHER COUNT / EXPRESSION</label>
                      <input
                        id="manager-cash-expression"
                        placeholder="e.g. 450000 + 3 × 20000"
                        value={data.shift.managerCash?.cashExpression ?? ""}
                        onChange={(event) => setData((current) => ({
                          ...current,
                          shift: {
                            ...current.shift,
                            managerCash: {
                              ...current.shift.managerCash,
                              cashExpression: event.target.value,
                            },
                          },
                        }))}
                      />
                      <small>Added to denomination total · supports +, −, ×, ÷ and parentheses</small>
                      <div className="manager-cash-totals">
                        <div><span>Denominations</span><b>{money(managerCash.denominationCount)}</b></div>
                        <div><span>Expression / other</span><b>{money(managerCash.expressionCount)}</b></div>
                        <div><span>Total received</span><b>{money(managerCash.counted)}</b></div>
                      </div>
                    </div>
                  </div>
                </section>
              )}
              {shiftOpen ? (
                <>
                  <MeterWorkspace
                    meterRows={data.meterRows}
                    pumpGroups={data.pumpGroups}
                    staff={data.staff}
                    onUpdateRow={updateMeterRow}
                    onAssignGroup={assignPumpGroup}
                    onAddMeter={addMeter}
                    onAddGroup={addPumpGroup}
                    onRemoveMeter={removeMeter}
                  />
                  <div className="workspace-grid">
                    <StaffList
                      staff={data.staff}
                      state={data}
                      selectedId={selectedStaff?.id}
                      onSelect={setActiveStaffId}
                      onRemove={removeAttendant}
                      onRestore={restoreAttendant}
                      onAdd={() => {
                        const name = window.prompt("Attendant name")?.trim();
                        if (!name) return;
                        const id = newId("staff");
                        setData((current) => ({
                          ...current,
                          staff: [
                            ...current.staff,
                            {
                              id,
                              name,
                              initials: name
                                .split(/\s+/)
                                .map((part) => part[0])
                                .join("")
                                .slice(0, 2)
                                .toUpperCase(),
                              role: "Attendant",
                              drops: [],
                              credits: [],
                              expenses: [],
                              cashless: [],
                              cardSales: "0",
                              cardTopups: "0",
                              denominations: Object.fromEntries(
                                DENOMINATIONS.map((value) => [value, ""]),
                              ),
                              cashExpression: "",
                            },
                          ],
                        }));
                        setActiveStaffId(id);
                      }}
                    />
                    {selectedStaff && (
                      <StaffCloseout
                        person={selectedStaff}
                        totals={totals}
                        data={data}
                        updateLine={updateLine}
                        addLine={addLine}
                        removeLine={removeLine}
                        updateStaff={updateStaff}
                        unassignTransaction={unassignTransaction}
                        assignTransaction={assignTransaction}
                        setActiveView={setActiveView}
                      />
                    )}
                  </div>
                </>
              ) : (
                <section className="panel closed-summary">
                  <span className="closed-check">✓</span>
                  <div>
                    <h2>{data.shift.name} recorded</h2>
                    <p>
                      {money(summary.sales)} sales · {money(summary.demanded)}{" "}
                      cash demanded · {summary.staff.length} attendants
                    </p>
                    <p>
                      Meter readings are ready to carry forward when you start
                      the next shift.
                    </p>
                  </div>
                  <button
                    className="button button-outline"
                    onClick={() => handleExportReport(data)}
                  >
                    ↓ <span>CSV</span>
                  </button>
                  <button
                    className="button button-outline"
                    onClick={() => handleExportWorkbook(data)}
                  >
                    ▦ <span>Excel workbook</span>
                  </button>
                  <button
                    className="button button-primary"
                    onClick={() => setStartDialog(true)}
                  >
                    ＋ <span>Start next shift</span>
                  </button>
                </section>
              )}
            </>
          )}

          {activeView === "transactions" && (
            <TransactionsPage
              data={data}
              filtered={filteredTransactions}
              pastMatches={pastTransactionMatches}
              providers={transactionProviders}
              provider={transactionProvider}
              setProvider={setTransactionProvider}
              search={transactionSearch}
              setSearch={setTransactionSearch}
              newTransaction={newTransaction}
              setNewTransaction={setNewTransaction}
              lookupResult={lookupResult}
              setLookupResult={setLookupResult}
              onLookup={lookupTransaction}
              onAdd={addManualTransaction}
              onImport={(event) => importCsv(event, "transactions")}
            />
          )}
          {activeView === "fuel" && (
            <FuelPage
              data={data}
              appUsers={appUsers}
              updateStaff={updateStaff}
              onAssignUser={assignCardUser}
              onImport={(event) => importCsv(event, "cards")}
              onDownloadTemplate={handleDownloadFuelTemplate}
            />
          )}
          {activeView === "history" && (
            archiveDraft ? (
              <ArchivedShiftViewer
                shift={archiveDraft}
                profile={profile}
                editing={archiveEditing}
                setEditing={setArchiveEditing}
                setShift={setArchiveDraft}
                onBack={() => {
                  setArchiveDraft(null);
                  setArchiveEditing(false);
                }}
                onSave={handleSaveArchive}
                onExportCsv={handleExportReport}
                onExportWorkbook={handleExportWorkbook}
              />
            ) : (
              <HistoryPage
                history={data.history}
                onOpen={(shift) => {
                  setArchiveDraft(shift);
                  setArchiveEditing(false);
                }}
                onExportCsv={handleExportReport}
                onExportWorkbook={handleExportWorkbook}
              />
            )
          )}
          <footer className="page-footer">
            <span>
              SHIFTS <span>·</span> {profile.siteLocation.toUpperCase()}
            </span>
            <span>{saveStatus} · Local station API</span>
          </footer>
        </div>
      </main>
      {startDialog && (
        <div className="dialog-backdrop">
          <form
            className="start-dialog"
            onSubmit={handleStartShift}
            role="dialog"
            aria-modal="true"
            aria-labelledby="start-shift-title"
          >
            <h2 id="start-shift-title">Start next shift</h2>
            <p>
              Each nozzle's closing meter will become the new opening meter.
              Pump groups stay configured.
            </p>
            <label>
              Shift name
              <input
                autoFocus
                required
                value={nextShift.name}
                onChange={(event) =>
                  setNextShift((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Shift date
              <input
                type="date"
                required
                value={nextShift.date}
                onChange={(event) =>
                  setNextShift((current) => ({
                    ...current,
                    date: event.target.value,
                  }))
                }
              />
            </label>
            <div className="dialog-actions">
              <button
                type="button"
                className="button button-outline"
                onClick={() => setStartDialog(false)}
              >
                Cancel
              </button>
              <button type="submit" className="button button-primary">
                Start shift
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function AuthPage({ mode, setMode, form, setForm, busy, error, onSubmit }) {
  const isSignup = mode === "signup";
  const update = (key, value) =>
    setForm((current) => ({ ...current, [key]: value }));

  return (
    <main className="auth-shell">
      <aside className="auth-brand-panel">
        <a className="auth-brand" href="#shifts">
          <span className="brand-mark">S</span>
          <span>SHIFTS</span>
        </a>
        <div className="auth-brand-copy">
          <span className="auth-kicker">STATION CONTROL</span>
          <h1>
            Every shift.
            <br />
            Accounted for.
          </h1>
          <p>Secure access to your station workspace.</p>
        </div>
        <span className="auth-site-mark">FIELD OPERATIONS · UGANDA</span>
      </aside>
      <section className="auth-form-panel">
        <form className="auth-form" onSubmit={onSubmit}>
          <p className="auth-kicker">
            {isSignup ? "CREATE YOUR PROFILE" : "STATION WORKSPACE"}
          </p>
          <h2>{isSignup ? "Create account" : "Welcome back"}</h2>
          <p className="auth-intro">
            {isSignup
              ? "Set up your SHIFTS access."
              : "Sign in to continue to your station."}
          </p>
          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}
          {isSignup && (
            <>
              <label>
                Full name
                <input
                  autoComplete="name"
                  required
                  minLength="2"
                  maxLength="100"
                  value={form.name}
                  onChange={(event) => update("name", event.target.value)}
                />
              </label>
              <label>
                Site location
                <input
                  autoComplete="organization-title"
                  required
                  minLength="2"
                  maxLength="120"
                  placeholder="e.g. Kampala North"
                  value={form.siteLocation}
                  onChange={(event) =>
                    update("siteLocation", event.target.value)
                  }
                />
              </label>
            </>
          )}
          <label>
            Email address
            <input
              type="email"
              autoComplete="email"
              required
              value={form.email}
              onChange={(event) => update("email", event.target.value)}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete={isSignup ? "new-password" : "current-password"}
              required
              minLength={isSignup ? 10 : undefined}
              value={form.password}
              onChange={(event) => update("password", event.target.value)}
            />
            {isSignup && <small>Use at least 10 characters.</small>}
          </label>
          <button
            className="button button-primary auth-submit"
            type="submit"
            disabled={busy}
          >
            {busy ? "Please wait…" : isSignup ? "Create account" : "Sign in"}
          </button>
          <p className="auth-switch">
            {isSignup ? "Already have a profile?" : "New to this station?"}{" "}
            <button
              type="button"
              onClick={() => {
                setMode(isSignup ? "signin" : "signup");
                update("password", "");
              }}
            >
              {isSignup ? "Sign in" : "Create account"}
            </button>
          </p>
        </form>
        <div className="auth-footer">
          SHIFTS <span>·</span> PRIVATE STATION ACCESS
        </div>
      </section>
    </main>
  );
}

function SummaryItem({ icon, tone, label, value }) {
  return (
    <div className="summary-item">
      <span className={`summary-icon ${tone}`}>{icon}</span>
      <div>
        <small>{label}</small>
        <b>{value}</b>
      </div>
    </div>
  );
}

function StaffList({ staff, state, selectedId, onSelect, onAdd, onRemove, onRestore }) {
  return (
    <section className="staff-panel panel">
      <div className="panel-heading">
        <div>
          <h2>Attendants</h2>
          <p>{staff.length} assigned to this shift</p>
        </div>
        <button className="icon-button" title="Add attendant" onClick={onAdd}>
          ＋
        </button>
      </div>
      <div className="staff-list">
        {staff.map((person, index) => {
          const totals = staffTotals(person, state);
          return (
            <button
              key={person.id}
              className={`staff-row ${person.id === selectedId ? "selected" : ""}`}
              onClick={() => onSelect(person.id)}
            >
              <span className={`avatar avatar-${index % 4}`}>
                {person.initials}
              </span>
              <span className="staff-name">
                <b>{person.name}</b>
                <small>
                  {totals.pumpCount} pump{totals.pumpCount === 1 ? "" : "s"} ·{" "}
                  {person.role}
                </small>
              </span>
              <span className="staff-amount">
                {money(totals.demanded)}
                <small>
                  {totals.hasCounted
                    ? totals.difference === 0
                      ? "Balanced"
                      : "Needs review"
                    : "Not counted"}
                </small>
              </span>
              <span
                className="staff-remove"
                role="button"
                tabIndex={0}
                title={`Remove ${person.name} from future shifts`}
                aria-label={`Remove ${person.name}`}
                onClick={(event) => {
                  event.stopPropagation()
                  onRemove(person.id)
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault()
                    event.stopPropagation()
                    onRemove(person.id)
                  }
                }}
              >×</span>
            </button>
          );
        })}
      </div>
      {(state.staffArchive ?? []).length > 0 && (
        <div className="inactive-attendant-list">
          <small>REMOVED ATTENDANTS</small>
          {(state.staffArchive ?? []).map((person) => (
            <button type="button" key={person.id} onClick={() => onRestore(person.id)}>
              <span>{person.initials}</span>
              <b>{person.name}</b>
              <span className="restore-label">Restore</span>
            </button>
          ))}
        </div>
      )}
      <div className="staff-panel-footer">
        <span className="online-dot" /> Shift active
      </div>
    </section>
  );
}

function StaffCloseout({
  person,
  totals,
  data,
  updateLine,
  addLine,
  removeLine,
  updateStaff,
  unassignTransaction,
  assignTransaction,
  setActiveView,
}) {
  const update = (key, value) =>
    updateStaff(person.id, (current) => ({ ...current, [key]: value }));
  return (
    <section className="detail-column">
      <div className="person-heading">
        <div className="person-title">
          <span className="avatar avatar-large avatar-0">
            {person.initials}
          </span>
          <div>
            <h2 style={{ display: "flex", alignItems: "baseline", gap: "12px", flexWrap: "wrap" }}>
              {person.name}
              <span style={{ color: "#1769aa", fontSize: "12px", fontWeight: 650 }}>
                {money(totals.sales)} pump sales
              </span>
            </h2>
            <p>
              {person.role} <span>·</span> {totals.nozzleCount} assigned nozzle
              {totals.nozzleCount === 1 ? "" : "s"}
            </p>
          </div>
        </div>
        <span className="status-tag available">Balance in progress</span>
      </div>
      <section className="panel adjustments-panel">
        <div className="panel-heading">
          <div>
            <h2>Adjustments</h2>
            <p>Payments and deductions assigned to this attendant.</p>
          </div>
          <span className="adjustment-count">
            {person.drops.length +
              person.credits.length +
              person.expenses.length +
              person.cashless.length}{" "}
            entries
          </span>
        </div>
        <AdjustmentRows
          title="Cash drops"
          subtitle="Cash banked during shift"
          icon="↓"
          collection="drops"
          items={person.drops}
          total={totals.drops}
          updateLine={updateLine}
          addLine={addLine}
          removeLine={removeLine}
        />
        <AdjustmentRows
          title="Credit sales"
          subtitle="Invoices billed to companies"
          icon="▣"
          collection="credits"
          items={person.credits}
          total={totals.credits}
          updateLine={updateLine}
          addLine={addLine}
          removeLine={removeLine}
        />
        <div className="adjustment-row">
          <div className="adjustment-label">
            <span className="adjustment-icon cashless-icon">⇄</span>
            <div>
              <b>Cashless payments</b>
              <small>Assigned transactions</small>
            </div>
          </div>
          <div className="adjustment-entries">
            {person.cashless.map((id) => {
              const transaction = data.transactions.find(
                (item) => item.id === id,
              );
              return (
                transaction && (
                  <div className="assigned-transaction" key={id}>
                    <span className="provider-pill">
                      {transaction.provider}
                    </span>
                    <code>{transaction.id}</code>
                    <span>{transaction.reference}</span>
                    <b>{money(amount(transaction.amount))}</b>
                    <button
                      className="row-delete"
                      aria-label="Unassign transaction"
                      onClick={() => unassignTransaction(id)}
                    >
                      ×
                    </button>
                  </div>
                )
              );
            })}
            {data.transactions.some((transaction) => transaction.status === "available") ? (
              <select
                className="add-row-link"
                aria-label="Assign unassigned cashless transaction"
                value=""
                onChange={(event) => event.target.value && assignTransaction(event.target.value, person.id)}
              >
                <option value="">＋ Assign transaction to this attendant</option>
                {data.transactions.filter((transaction) => transaction.status === "available").map((transaction) => (
                  <option key={transaction.id} value={transaction.id}>{transaction.id} · {money(amount(transaction.amount))}</option>
                ))}
              </select>
            ) : (
              <button className="add-row-link" onClick={() => setActiveView("transactions")}>＋ Import cashless transaction</button>
            )}
          </div>
          <b className="adjustment-total">− {money(totals.cashless)}</b>
        </div>
        <AdjustmentRows
          title="Other expenses"
          subtitle="Shift expenses and notes"
          icon="↗"
          collection="expenses"
          items={person.expenses}
          total={totals.expenses}
          updateLine={updateLine}
          addLine={addLine}
          removeLine={removeLine}
        />
        <div className="adjustment-row fuel-adjustment">
          <div className="adjustment-label">
            <span className="adjustment-icon fuel-icon">▤</span>
            <div>
              <b>Fuel card net</b>
              <small>Card sales minus top-ups</small>
            </div>
          </div>
          <div className="fuel-card-fields">
            <label>
              Sales{" "}
              <AmountInput
                label="Fuel card sales"
                value={person.cardSales}
                onChange={(value) => update("cardSales", value)}
              />
            </label>
            <span>−</span>
            <label>
              Top-ups{" "}
              <AmountInput
                label="Fuel card top-ups"
                value={person.cardTopups}
                onChange={(value) => update("cardTopups", value)}
              />
            </label>
          </div>
          <b
            className={`adjustment-total ${totals.fuelCardAdjustment < 0 ? "negative" : ""}`}
          >
            {totals.fuelCardAdjustment < 0 ? "−" : "+"}{" "}
            {money(Math.abs(totals.fuelCardAdjustment))}
          </b>
        </div>
        <div className="demand-total">
          <div>
            <span>Last cash demanded</span>
            <small>
              Sales − drops + card net − cashless − credit − expenses
            </small>
          </div>
          <b>{money(totals.demanded)}</b>
        </div>
      </section>
      <section className="panel cash-panel">
        <div className="panel-heading">
          <div>
            <h2>Cash count</h2>
            <p>Denominations and arithmetic totals are both counted and added together.</p>
          </div>
          <span
            className={`variance-pill ${totals.difference === 0 ? "even" : totals.hasCounted ? "uneven" : ""}`}
          >
            {totals.hasCounted
              ? `${totals.difference > 0 ? "+" : ""}${money(totals.difference)} variance`
              : "Not counted"}
          </span>
        </div>
        <div className="cash-count-layout">
          <div className="denomination-grid">
            {DENOMINATIONS.map((denomination) => (
              <label className="denomination-row" key={denomination}>
                <span>UGX {denomination.toLocaleString("en-UG")}</span>
                <span>×</span>
                <input
                  aria-label={`${denomination} shilling notes`}
                  inputMode="decimal"
                  placeholder="0"
                  value={person.denominations[denomination]}
                  onChange={(event) =>
                    updateStaff(person.id, (current) => ({
                      ...current,
                      denominations: {
                        ...current.denominations,
                        [denomination]: event.target.value,
                      },
                    }))
                  }
                />
                <b>
                  {money(
                    denomination * amount(person.denominations[denomination]),
                  ).replace("UGX ", "")}
                </b>
              </label>
            ))}
          </div>
          <div className="cash-expression">
            <label htmlFor="cash-expression">OR ENTER TOTAL</label>
            <input
              id="cash-expression"
              placeholder="e.g. 450000 + 3 × 20000"
              value={person.cashExpression}
              onChange={(event) => update("cashExpression", event.target.value)}
            />
            <small>Supports +, −, ×, ÷ and parentheses</small>
            <div className="counted-total">
              <span>Counted cash</span>
              <b>{money(totals.counted)}</b>
            </div>
            <div
              className={`difference-total ${totals.difference === 0 ? "exact" : ""}`}
            >
              <span>Difference</span>
              <b>{money(totals.difference)}</b>
            </div>
          </div>
        </div>
        <div
          className={`reconcile-message ${totals.hasCounted && totals.difference === 0 ? "reconciled" : ""}`}
        >
          <span>
            {totals.hasCounted && totals.difference === 0 ? "✓" : "!"}
          </span>
          {totals.hasCounted && totals.difference === 0
            ? "Cash counted matches the amount demanded."
            : totals.difference > 0
              ? `Over by ${money(totals.difference)}. Verify the count or recorded payments.`
              : totals.hasCounted
                ? `Short by ${money(Math.abs(totals.difference))}. Verify the count or recorded payments.`
                : "Enter cash counted to compare against the amount demanded."}
        </div>
      </section>
    </section>
  );
}

function AdjustmentRows({
  title,
  subtitle,
  icon,
  collection,
  items,
  total,
  updateLine,
  addLine,
  removeLine,
}) {
  const addText = {
    drops: "Add cash drop",
    credits: "Add credit invoice",
    expenses: "Add expense",
  }[collection];
  const blank =
    collection === "credits"
      ? {
          id: newId("credit"),
          company: "",
          vehicle: "",
          product: "PMS",
          litres: "0",
          price: "5600",
        }
      : {
          id: newId(collection),
          note: collection === "drops" ? "Cash drop" : "",
          amount: "0",
        };
  return (
    <div className="adjustment-row">
      <div className="adjustment-label">
        <span
          className={`adjustment-icon ${collection === "drops" ? "drop-icon" : collection === "credits" ? "credit-icon" : "expense-icon"}`}
        >
          {icon}
        </span>
        <div>
          <b>{title}</b>
          <small>{subtitle}</small>
        </div>
      </div>
      <div className="adjustment-entries">
        {items.map((item) =>
          collection === "credits" ? (
            <div className="credit-entry" key={item.id}>
              <input
                aria-label="Company name"
                placeholder="Company name"
                value={item.company}
                onChange={(event) =>
                  updateLine(collection, item.id, "company", event.target.value)
                }
              />
              <input
                aria-label="Vehicle plate"
                placeholder="Vehicle plate"
                value={item.vehicle}
                onChange={(event) =>
                  updateLine(collection, item.id, "vehicle", event.target.value)
                }
              />
              <select
                aria-label="Credit product"
                value={item.product}
                onChange={(event) =>
                  updateLine(collection, item.id, "product", event.target.value)
                }
              >
                <option>PMS</option>
                <option>AGO</option>
                <option>Other</option>
              </select>
              <AmountInput
                label="Litres"
                value={item.litres}
                onChange={(value) =>
                  updateLine(collection, item.id, "litres", value)
                }
              />
              <span className="multiply">×</span>
              <AmountInput
                label="Price per litre"
                value={item.price}
                onChange={(value) =>
                  updateLine(collection, item.id, "price", value)
                }
              />
              <b className="line-total">
                {money(amount(item.litres) * amount(item.price))}
              </b>
              <button
                className="row-delete"
                onClick={() => removeLine(collection, item.id)}
                aria-label="Remove invoice"
              >
                ×
              </button>
            </div>
          ) : (
            <div className="entry-line" key={item.id}>
              <input
                aria-label={`${title} narration`}
                placeholder={
                  title === "Cash drops" ? "Drop note" : "Expense narration"
                }
                value={item.note}
                onChange={(event) =>
                  updateLine(collection, item.id, "note", event.target.value)
                }
              />
              <AmountInput
                label={`${title} amount`}
                value={item.amount}
                onChange={(value) =>
                  updateLine(collection, item.id, "amount", value)
                }
              />
              <button
                className="row-delete"
                onClick={() => removeLine(collection, item.id)}
                aria-label={`Remove ${title.toLowerCase()}`}
              >
                ×
              </button>
            </div>
          ),
        )}
        <button
          className="add-row-link"
          onClick={() => addLine(collection, blank)}
        >
          ＋ {addText}
        </button>
      </div>
      <b className="adjustment-total">− {money(total)}</b>
    </div>
  );
}

function TransactionsPage({
  data,
  filtered,
  pastMatches,
  providers,
  provider,
  setProvider,
  search,
  setSearch,
  newTransaction,
  setNewTransaction,
  lookupResult,
  setLookupResult,
  onLookup,
  onAdd,
  onImport,
}) {
  return (
    <section className="subpage">
      <div className="page-heading">
        <div>
          <p className="eyebrow">PAYMENT RECONCILIATION</p>
          <h1>Cashless register</h1>
          <p className="page-subtitle">
            Search an ID before adding it. Filter this shift by provider, or
            search previous shifts for an existing reference.
          </p>
        </div>
        <label className="button button-outline upload-label">
          ↑ <span>Import CSV</span>
          <input type="file" accept=".csv,text/csv" onChange={onImport} />
        </label>
      </div>
      <div className="register-summary">
        <div>
          <small>UNASSIGNED</small>
          <b>
            {
              data.transactions.filter((item) => item.status === "available")
                .length
            }
          </b>
        </div>
        <div>
          <small>ASSIGNED THIS SHIFT</small>
          <b>
            {
              data.transactions.filter((item) => item.status === "assigned")
                .length
            }
          </b>
        </div>
        <div>
          <small>REGISTER VALUE</small>
          <b>
            {money(
              data.transactions.reduce(
                (sum, item) => sum + amount(item.amount),
                0,
              ),
            )}
          </b>
        </div>
      </div>
      <section className="panel register-panel">
        <div className="panel-heading">
          <div>
            <h2>Transactions</h2>
            <p>New entries are checked against this shift and previous shifts.</p>
          </div>
          <div className="cashless-filters">
            <select aria-label="Filter by provider" value={provider} onChange={(event) => setProvider(event.target.value)}>
              <option>All providers</option>
              {providers.map((item) => <option key={item}>{item}</option>)}
            </select>
            <input
              className="search-input"
              placeholder="Search ID or last 4 digits"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>
        <form className="manual-transaction transaction-lookup" onSubmit={onAdd}>
          <input
            required
            aria-label="Full transaction ID"
            placeholder="Full transaction ID"
            value={newTransaction.id}
            onChange={(event) => {
              setLookupResult(null);
              setNewTransaction((current) => ({ ...current, id: event.target.value }));
            }}
          />
          <button className="button button-outline" type="button" onClick={onLookup}>⌕ <span>Search ID</span></button>
          {lookupResult && <div className={`lookup-result ${lookupResult.status}`}>{lookupResult.message}</div>}
          {lookupResult?.status === "new" && <>
            <select aria-label="New transaction provider" value={newTransaction.provider} onChange={(event) => setNewTransaction((current) => ({ ...current, provider: event.target.value }))}>
              {PAYMENT_METHODS.map((method) => <option key={method}>{method}</option>)}
            </select>
            <AmountInput
              label="Transaction amount"
              value={newTransaction.amount}
              onChange={(value) => setNewTransaction((current) => ({ ...current, amount: value }))}
            />
            <button className="button button-primary" type="submit">＋ Add transaction</button>
          </>}
        </form>
        <div className="register-table-wrap">
          <table className="register-table">
            <thead>
              <tr>
                <th>TRANSACTION</th>
                <th>PROVIDER</th>
                <th>AMOUNT</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((transaction) => (
                <tr key={transaction.id}>
                  <td>
                    <b>{transaction.id}</b>
                    <small>{transaction.reference}</small>
                  </td>
                  <td>
                    <span className="provider-pill">
                      {transaction.provider}
                    </span>
                  </td>
                  <td>{money(amount(transaction.amount))}</td>
                  <td>
                    <span className={`status-tag ${transaction.status}`}>
                      {transaction.status === "assigned"
                        ? "Assigned"
                        : "Available"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {search.trim() && pastMatches.length > 0 && <section className="panel register-panel past-transaction-panel">
        <div className="panel-heading"><div><h2>Found in previous shifts</h2><p>These IDs are already recorded and cannot be added again.</p></div></div>
        <div className="register-table-wrap"><table className="register-table"><thead><tr><th>TRANSACTION</th><th>PROVIDER</th><th>AMOUNT</th><th>ATTENDANT</th><th>SHIFT</th><th>DATE</th></tr></thead><tbody>
          {pastMatches.map((transaction) => <tr key={`${transaction.shiftId ?? transaction.shiftName}-${transaction.id}`}><td><b>{transaction.id}</b><small>{transaction.reference}</small></td><td>{transaction.provider}</td><td>{money(amount(transaction.amount))}</td><td>{data.staff.find((person) => person.id === transaction.staffId)?.name ?? ""}</td><td>{transaction.shiftName}</td><td>{transaction.shiftDate}</td></tr>)}
        </tbody></table></div>
      </section>}
    </section>
  );
}

function FuelPage({ data, appUsers, updateStaff, onAssignUser, onImport, onDownloadTemplate }) {
  const cardAssignments = data.shift.cardAssignments ?? {};
  const cardSales = data.shift && Object.prototype.hasOwnProperty.call(data.shift, "cardSales")
    ? amount(data.shift.cardSales)
    : data.staff.reduce((sum, person) => sum + amount(person.cardSales), 0);
  const cardTopups = data.shift && Object.prototype.hasOwnProperty.call(data.shift, "cardTopups")
    ? amount(data.shift.cardTopups)
    : data.staff.reduce((sum, person) => sum + amount(person.cardTopups), 0);
  return (
    <section className="subpage">
      <div className="page-heading">
        <div>
          <p className="eyebrow">CARD RECONCILIATION</p>
          <h1>Fuel card sales</h1>
          <p className="page-subtitle">
            Sales less top-ups is applied to each attendant's cash demanded.
          </p>
        </div>
        <div className="fuel-import-actions">
          <button className="button button-outline" onClick={onDownloadTemplate}>↓ <span>Download template</span></button>
          <label className="button button-primary upload-label">
            ↑ <span>Upload card file</span>
            <input type="file" accept=".csv,text/csv" onChange={onImport} />
          </label>
        </div>
      </div>
      <div className="upload-hint">
        CSV columns in this order: <code>amount,type,name</code>. Use <code>sale</code> or{" "}
        <code>topup</code> in the type column; name must match an attendant.
      </div>
      <section className="panel register-panel">
        <div className="panel-heading">
          <div>
            <h2>App users</h2>
            <p>Assign users to attendants for this shift.</p>
          </div>
        </div>
        <div className="register-table-wrap">
          <table className="register-table">
            <thead><tr><th>APP USER</th><th>ASSIGNED ATTENDANT</th></tr></thead>
            <tbody>
              {appUsers.map((user) => (
                <tr key={user.id}>
                  <td><b>{user.name}</b><small>{user.email}</small></td>
                  <td>
                    <select aria-label={`Assign ${user.name} to attendant`} value={cardAssignments[user.id] ?? ""} onChange={(event) => onAssignUser(user.id, event.target.value)}>
                      <option value="">Unassigned</option>
                      {data.staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="register-summary">
        <div><small>SHIFT CARD SALES</small><b>{money(cardSales)}</b></div>
        <div><small>SHIFT TOP-UPS</small><b>{money(cardTopups)}</b></div>
        <div><small>NET CARD ADJUSTMENT</small><b>{money(cardSales - cardTopups)}</b></div>
      </div>
      <section className="panel register-panel">
        <div className="panel-heading">
          <div>
            <h2>Attendant card totals</h2>
            <p>Re-uploading a category replaces its current imported total.</p>
          </div>
        </div>
        <div className="register-table-wrap">
          <table className="register-table fuel-table">
            <thead>
              <tr>
                <th>ATTENDANT</th>
                <th>FUEL CARD SALES</th>
                <th>TOP-UPS</th>
                <th>NET ADJUSTMENT</th>
              </tr>
            </thead>
            <tbody>
              {data.staff.map((person, index) => (
                <tr key={person.id}>
                  <td>
                    <span className={`avatar avatar-${index % 4}`}>
                      {person.initials}
                    </span>
                    <b>{person.name}</b>
                  </td>
                  <td>
                    <AmountInput
                      label={`${person.name} card sales`}
                      value={person.cardSales}
                      onChange={(value) =>
                        updateStaff(person.id, (current) => ({
                          ...current,
                          cardSales: value,
                        }))
                      }
                    />
                  </td>
                  <td>
                    <AmountInput
                      label={`${person.name} card top-ups`}
                      value={person.cardTopups}
                      onChange={(value) =>
                        updateStaff(person.id, (current) => ({
                          ...current,
                          cardTopups: value,
                        }))
                      }
                    />
                  </td>
                  <td className="sales-cell">
                    {money(
                      amount(person.cardSales) - amount(person.cardTopups),
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}

function HistoryPage({ history, onOpen, onExportCsv, onExportWorkbook }) {
  return (
    <section className="subpage">
      <div className="page-heading">
        <div>
          <p className="eyebrow">STATION RECORDS</p>
          <h1>Shift history</h1>
          <p className="page-subtitle">
            Open any archived close-out. Only the account that closed it can edit.
          </p>
        </div>
      </div>
      <section className="panel register-panel">
        <div className="panel-heading">
          <div>
            <h2>Closed shifts</h2>
            <p>
              {history.length} recorded close-out
              {history.length === 1 ? "" : "s"}
            </p>
          </div>
          <span className="export-format">CSV and Excel reports</span>
        </div>
        <div className="register-table-wrap">
          <table className="register-table">
            <thead>
              <tr>
                <th>SHIFT</th>
                <th>DATE</th>
                <th>ATTENDANTS</th>
                <th>SALES</th>
                <th>CASH DEMANDED</th>
                <th>SHORTAGE</th>
                <th>EXCESS</th>
                <th>CLOSED AT</th>
                <th>OPEN / EXPORT</th>
              </tr>
            </thead>
            <tbody>
              {history.map((shift) => (
                <tr key={shift.id}>
                  <td>
                    <b>{shift.name}</b>
                  </td>
                  <td>
                    {new Date(`${shift.date}T12:00:00`).toLocaleDateString(
                      "en-GB",
                    )}
                  </td>
                  <td>{shift.totals.staff.length}</td>
                  <td>{money(shift.totals.sales)}</td>
                  <td>{money(shift.totals.demanded)}</td>
                  <td>{money(Math.max(0, Math.round(shift.totals.demanded) - Math.round(shift.totals.counted)))}</td>
                  <td>{money(Math.max(0, Math.round(shift.totals.counted) - Math.round(shift.totals.demanded)))}</td>
                  <td>{new Date(shift.closedAt).toLocaleString("en-GB")}</td>
                  <td>
                    <div className="history-actions">
                      <button className="button button-outline button-small" onClick={() => onOpen(shift)}>View</button>
                      <button className="button button-outline button-small" onClick={() => onExportCsv(shift)}>CSV</button>
                      <button className="button button-outline button-small" onClick={() => onExportWorkbook(shift)}>XLSX</button>
                    </div>
                  </td>
                </tr>
              ))}
              {history.length === 0 && (
                <tr>
                  <td className="empty-meter-row" colSpan="9">
                    No shifts have been closed yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}

function ArchivedShiftViewer({ shift, profile, editing, setEditing, setShift, onBack, onSave, onExportCsv, onExportWorkbook }) {
  const canEdit = shift.closedBy === profile.id;
  const totals = shiftTotals(shift);
  const reportRows = createShiftReportRows(shift).filter((row) => ![
    "NOZZLE_SALE", "ATTENDANT_BALANCE", "SHIFT_TOTAL",
  ].includes(row.record_type));
  const updateMeter = (meterId, key, value) => setShift((current) => ({
    ...current,
    meterRows: current.meterRows.map((row) => row.id === meterId ? { ...row, [key]: value } : row),
  }));
  const updateCashExpression = (staffId, value) => setShift((current) => ({
    ...current,
    staff: current.staff.map((person) => person.id === staffId ? { ...person, cashExpression: value } : person),
  }));
  const updateAdjustment = (record, changes) => setShift((current) => {
    const person = current.staff.find((item) => item.name === record.attendant);
    if (record.record_type === "CASHLESS_PAYMENT") {
      return {
        ...current,
        transactions: current.transactions.map((transaction) => transaction.id === record.transaction_id ? { ...transaction, ...changes } : transaction),
      };
    }
    if (!person) return current;
    const collection = record.record_type === "CASH_DROP" ? "drops" : record.record_type === "CREDIT_INVOICE" ? "credits" : record.record_type === "OTHER_EXPENSE" ? "expenses" : null;
    if (collection) return {
      ...current,
      staff: current.staff.map((item) => item.id === person.id ? {
        ...item,
        [collection]: item[collection].map((entry) => entry.id === record.reference ? { ...entry, ...changes } : entry),
      } : item),
    };
    const key = record.record_type === "FUEL_CARD_SALE" ? "cardSales" : record.record_type === "FUEL_CARD_TOPUP" ? "cardTopups" : null;
    return key ? { ...current, staff: current.staff.map((item) => item.id === person.id ? { ...item, [key]: String(changes.amount ?? item[key]) } : item) } : current;
  });
  const reassignArchivedPayment = (transactionId, staffId) => setShift((current) => ({
    ...current,
    transactions: current.transactions.map((transaction) => transaction.id === transactionId ? { ...transaction, staffId, status: staffId ? "assigned" : "available" } : transaction),
    staff: current.staff.map((person) => {
      const cashless = person.cashless.filter((id) => id !== transactionId);
      return person.id === staffId ? { ...person, cashless: [...cashless, transactionId] } : { ...person, cashless };
    }),
  }));

  return (
    <section className="subpage archive-detail">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ARCHIVED SHIFT · {shift.date}</p>
          <h1>{shift.name}</h1>
          <p className="page-subtitle">Closed {new Date(shift.closedAt).toLocaleString("en-GB")} · {canEdit ? "Closed by your account" : "Read-only archive"}</p>
        </div>
        <div className="heading-actions">
          <button className="button button-outline" onClick={onBack}>← <span>All shifts</span></button>
          <button className="button button-outline" onClick={() => onExportCsv(shift)}>↓ <span>CSV</span></button>
          <button className="button button-outline" onClick={() => onExportWorkbook(shift)}>▦ <span>Excel workbook</span></button>
          {canEdit && !editing && <button className="button button-primary" onClick={() => setEditing(true)}>✎ <span>Edit archived shift</span></button>}
          {canEdit && editing && <button className="button button-primary" onClick={onSave}>✓ <span>Save archive</span></button>}
        </div>
      </div>
      {!canEdit && <div className="readonly-banner">This archived shift belongs to another account. You can review and export it, but not change it.</div>}
      <section className="summary-strip archive-summary">
        <SummaryItem icon="↗" tone="green" label="PUMP SALES" value={money(totals.sales)} />
        <SummaryItem icon="◎" tone="amber" label="CASH DEMANDED" value={money(totals.demanded)} />
        <SummaryItem icon="↓" tone="blue" label="CASH RECEIVED" value={money(totals.counted)} />
        <SummaryItem icon="≋" tone="coral" label={totals.counted < totals.demanded ? "SHIFT SHORTAGE" : "SHIFT EXCESS"} value={money(Math.abs(Math.round(totals.counted) - Math.round(totals.demanded)))} />
      </section>
      <section className="panel register-panel">
        <div className="panel-heading"><div><h2>Meter readings</h2><p>Saved nozzle snapshot from the close-out.</p></div></div>
        <div className="register-table-wrap"><table className="register-table"><thead><tr><th>PUMP GROUP</th><th>NOZZLE</th><th>PRODUCT</th><th>OPENING</th><th>CLOSING</th><th>LITRES</th><th>PRICE / L</th><th>SALES</th><th>ATTENDANT</th></tr></thead><tbody>
          {shift.meterRows.map((row) => {
            const litres = Math.max(0, amount(row.closing) - amount(row.opening));
            return <tr key={row.id}>
              <td>{editing ? <select aria-label={`${row.label} archive pump group`} value={row.groupId} onChange={(event) => updateMeter(row.id, "groupId", event.target.value)}>{shift.pumpGroups.map((group) => <option key={group.id} value={group.id}>{group.label}</option>)}</select> : shift.pumpGroups.find((group) => group.id === row.groupId)?.label}</td>
              <td>{row.label}</td><td>{row.product}</td>
              <td>{editing ? <input aria-label={`${row.label} archive opening meter`} value={row.opening} onChange={(event) => updateMeter(row.id, "opening", event.target.value)} /> : row.opening}</td>
              <td>{editing ? <input aria-label={`${row.label} archive closing meter`} value={row.closing} onChange={(event) => updateMeter(row.id, "closing", event.target.value)} /> : row.closing}</td>
              <td>{litres.toLocaleString("en-UG", { maximumFractionDigits: 2 })}</td>
              <td>{editing ? <input aria-label={`${row.label} archive price`} value={row.price} onChange={(event) => updateMeter(row.id, "price", event.target.value)} /> : money(amount(row.price))}</td>
              <td>{money(litres * amount(row.price))}</td>
              <td>{editing ? <select aria-label={`${row.label} archive attendant`} value={row.staffId} onChange={(event) => updateMeter(row.id, "staffId", event.target.value)}><option value="">Unassigned</option>{shift.staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select> : shift.staff.find((person) => person.id === row.staffId)?.name ?? "Unassigned"}</td>
            </tr>;
          })}
        </tbody></table></div>
      </section>
      <section className="panel register-panel">
        <div className="panel-heading"><div><h2>Attendant balances</h2><p>Shortages and excesses are calculated against received cash.</p></div></div>
        <div className="register-table-wrap"><table className="register-table"><thead><tr><th>ATTENDANT</th><th>SHORTAGE</th><th>EXCESS</th><th>SALES</th><th>DEMANDED</th><th>RECEIVED</th><th>CASH COUNT ENTRY</th></tr></thead><tbody>
          {shift.staff.map((person) => {
            const balance = staffTotals(person, shift);
            return <tr key={person.id}><td><b>{person.name}</b></td><td>{money(Math.max(0, -balance.difference))}</td><td>{money(Math.max(0, balance.difference))}</td><td>{money(balance.sales)}</td><td>{money(balance.demanded)}</td><td>{money(balance.counted)}</td><td>{editing ? <input aria-label={`${person.name} archive cash count`} value={person.cashExpression} placeholder="Expression or leave blank for denominations" onChange={(event) => updateCashExpression(person.id, event.target.value)} /> : person.cashExpression || (balance.hasCounted ? money(balance.counted) : "Not counted")}</td></tr>;
          })}
        </tbody></table></div>
      </section>
      <ArchiveAdjustmentsTable rows={reportRows} shift={shift} editing={editing} onUpdate={updateAdjustment} onAssignPayment={reassignArchivedPayment} />
    </section>
  );
}

function ArchiveAdjustmentsTable({ rows, shift, editing, onUpdate, onAssignPayment }) {
  const detail = (row) => {
    if (row.record_type === "CREDIT_INVOICE") return editing ? <div className="archive-edit-fields"><input aria-label="Invoice company" value={row.company ?? ""} onChange={(event) => onUpdate(row, { company: event.target.value })} /><input aria-label="Invoice vehicle" value={row.vehicle ?? ""} onChange={(event) => onUpdate(row, { vehicle: event.target.value })} /><select aria-label="Invoice product" value={row.product ?? "PMS"} onChange={(event) => onUpdate(row, { product: event.target.value })}><option>PMS</option><option>AGO</option><option>Other</option></select><AmountInput label="Invoice litres" value={row.litres ?? "0"} onChange={(value) => onUpdate(row, { litres: value })} /><AmountInput label="Invoice price per litre" value={row.unit_price ?? "0"} onChange={(value) => onUpdate(row, { price: value })} /></div> : [row.company, row.vehicle, row.product, `${row.litres} L × ${money(amount(row.unit_price))}/L`].filter(Boolean).join(" · ");
    if (row.record_type === "CASH_DROP" || row.record_type === "OTHER_EXPENSE") return editing ? <input aria-label={`${row.record_type} narration`} value={row.description ?? ""} onChange={(event) => onUpdate(row, { note: event.target.value })} /> : row.description;
    if (row.record_type === "CASHLESS_PAYMENT") return editing ? <input aria-label="Cashless provider" value={row.provider ?? ""} onChange={(event) => onUpdate(row, { provider: event.target.value })} /> : row.provider;
    return row.description;
  };
  const amountCell = (row) => {
    if (!editing || row.record_type === "CREDIT_INVOICE") return row.amount_ugx === "" || row.amount_ugx === undefined ? "" : money(amount(row.amount_ugx));
    if (!["CASH_DROP", "OTHER_EXPENSE", "FUEL_CARD_SALE", "FUEL_CARD_TOPUP", "CASHLESS_PAYMENT"].includes(row.record_type)) return money(amount(row.amount_ugx));
    return <AmountInput label={`${row.record_type} amount`} value={row.amount_ugx ?? "0"} onChange={(value) => onUpdate(row, { amount: value })} />;
  };

  return <section className="panel register-panel">
    <div className="panel-heading"><div><h2>Shift adjustments</h2><p>Invoices, drops, expenses, card entries and cashless records at close.</p></div></div>
    <div className="register-table-wrap"><table className="register-table"><thead><tr><th>TYPE</th><th>ACCOUNT</th><th>ATTENDANT</th><th>REFERENCE / ID</th><th>DETAIL</th><th>AMOUNT</th></tr></thead><tbody>
      {rows.map((row, index) => {
        const transaction = row.record_type === "CASHLESS_PAYMENT" ? shift.transactions.find((item) => item.id === row.transaction_id) : null;
        return <tr key={`${row.record_type}-${row.reference ?? row.transaction_id ?? index}`}>
          <td>{row.record_type}</td><td>{row.account}</td>
          <td>{transaction && editing ? <select aria-label={`Archive assignment ${transaction.id}`} value={transaction.staffId ?? ""} onChange={(event) => onAssignPayment(transaction.id, event.target.value)}><option value="">Unassigned</option>{shift.staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select> : row.attendant}</td>
          <td>{row.transaction_id ?? row.reference}</td><td>{detail(row)}</td><td>{amountCell(row)}</td>
        </tr>;
      })}
      {rows.length === 0 && <tr><td className="empty-meter-row" colSpan="6">No adjustment records were entered for this shift.</td></tr>}
    </tbody></table></div>
  </section>;
}

function AmountInput({ label, value, onChange }) {
  return (
    <input
      className="amount-input"
      aria-label={label}
      inputMode="decimal"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={(event) => {
        const expression = event.target.value.trim();
        if (
          expression &&
          amount(expression) !== 0 &&
          /[()+*/-×÷−]/.test(expression)
        )
          onChange(String(amount(expression)));
      }}
    />
  );
}

export default App;
