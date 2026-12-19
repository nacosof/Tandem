import { FormEvent, useEffect, useRef, useState } from "react";
import {
  clearStorageSettings,
  getStorageLocation,
  getStorageSettings,
  moveFilesToS3,
  parseBucketUrl,
  pickStorageFolder,
  resetStorageLocation,
  saveStorageSettings,
  setStorageLocation,
  testStorageSettings,
  type S3Settings,
  type StorageLocation,
} from "../../shared/api/storage";
import { useT } from "../../shared/i18n/useT";
import { IconChevron, IconEye, IconEyeOff } from "../../shared/ui/icons";

const empty: S3Settings = {
  enabled: false,
  bucketUrl: "",
  endpoint: "",
  region: "",
  bucket: "",
  accessKey: "",
  secretKey: "",
  prefix: "tandem",
};

function hasConnection(settings: S3Settings) {
  return Boolean(
    settings.bucketUrl.trim() ||
      settings.bucket.trim() ||
      settings.accessKey.trim() ||
      settings.secretKey.trim() ||
      settings.enabled,
  );
}

function hasS3Details(settings: S3Settings) {
  return Boolean(
    settings.bucketUrl.trim() &&
      settings.bucket.trim() &&
      settings.region.trim() &&
      settings.accessKey.trim() &&
      settings.secretKey.trim(),
  );
}

function isConnected(settings: S3Settings, saved: boolean) {
  return saved && settings.enabled && hasS3Details(settings);
}

export function StorageSettingsPage() {
  const t = useT();
  const [settings, setSettings] = useState<S3Settings>(empty);
  const [savedSettings, setSavedSettings] = useState<S3Settings>(empty);
  const [location, setLocation] = useState<StorageLocation | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAccess, setShowAccess] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const connected = isConnected(savedSettings, saved);

  useEffect(() => {
    Promise.all([getStorageSettings(), getStorageLocation()])
      .then(([next, nextLocation]) => {
        const loaded = {
          ...next,
          region: next.bucketUrl.trim() ? next.region : "",
        };
        const nextSaved = hasConnection(next);
        setSettings(loaded);
        setSavedSettings(loaded);
        setSaved(nextSaved);
        setFormOpen(false);
        setLocation(nextLocation);
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointer(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [menuOpen]);

  function openForm() {
    setMenuOpen(false);
    setFormOpen(true);
    setMessage(null);
    setError(null);
  }

  async function onConnect() {
    setMenuOpen(false);
    setError(null);
    setMessage(null);
    if (!hasS3Details(settings)) {
      setError(t("storage.connectNeedsSetup"));
      return;
    }
    setBusy(true);
    try {
      const next = await saveStorageSettings({ ...settings, enabled: true });
      setSettings(next);
      setSavedSettings(next);
      setSaved(hasConnection(next));
      setFormOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onDisconnect() {
    setMenuOpen(false);
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const next = await saveStorageSettings({ ...savedSettings, enabled: false });
      setSettings(next);
      setSavedSettings(next);
      setSaved(hasConnection(next));
      setFormOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function update<K extends keyof S3Settings>(key: K, value: S3Settings[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  function updateBucketUrl(value: string) {
    const next = parseBucketUrl(value);
    setSettings((current) => ({
      ...current,
      bucketUrl: value,
      bucket: current.bucket.trim() ? current.bucket : next?.bucket || current.bucket,
    }));
  }

  async function onSave(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await saveStorageSettings(settings);
      setSettings(next);
      setSavedSettings(next);
      setSaved(hasConnection(next));
      setMenuOpen(false);
      setFormOpen(false);
      setMessage(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onTest() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await testStorageSettings(settings);
      setMessage(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onMove() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await saveStorageSettings(settings);
      setSettings(next);
      setSavedSettings(next);
      setSaved(hasConnection(next));
      const result = await moveFilesToS3();
      setMessage(
        t("storage.moved")
          .replace("{count}", String(result.moved))
          .replace("{missing}", String(result.missing)),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onClear() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const cleared = await clearStorageSettings();
      setSettings(cleared);
      setSavedSettings(cleared);
      setSaved(false);
      setMenuOpen(false);
      setFormOpen(false);
      setMessage(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onPickFolder() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const picked = await pickStorageFolder();
      if (!picked) return;
      const next = await setStorageLocation(picked);
      setLocation(next);
      setMessage(t("storage.locationSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onResetFolder() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const next = await resetStorageLocation();
      setLocation(next);
      setMessage(t("storage.locationSaved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="storage-form">
      <section className="storage-location">
        <div className="storage-location-head">
          <h4>{t("storage.location")}</h4>
          <span className={connected ? "" : "is-on"}>
            {connected ? t("storage.notInUse") : t("storage.inUse")}
          </span>
        </div>
        <p className="storage-path">{location?.path || t("storage.locationDefault")}</p>
        {location && !location.available ? (
          <p className="api-error">{t("storage.locationMissing")}</p>
        ) : null}
        <div className="api-actions">
          <button type="button" disabled={busy} onClick={onPickFolder}>
            {t("storage.locationPick")}
          </button>
          {location?.custom ? (
            <button type="button" disabled={busy} onClick={onResetFolder}>
              {t("storage.locationReset")}
            </button>
          ) : null}
        </div>
      </section>

    <section className="storage-s3">
      {formOpen ? null : (
      <div className="storage-s3-status" ref={menuRef}>
        <div className="storage-s3-copy">
          <strong>{t("storage.s3Title")}</strong>
          <span className={connected ? "is-on" : ""}>
            {connected ? t("storage.inUse") : t("storage.notInUse")}
          </span>
        </div>
        <button
          type="button"
          className={`storage-s3-arrow${menuOpen ? " is-open" : ""}`}
          aria-label={t("storage.menu")}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => setMenuOpen((current) => !current)}
        >
          <IconChevron />
        </button>
        {menuOpen ? (
          <div className="storage-s3-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={connected ? onDisconnect : onConnect}
            >
              {connected ? t("storage.disconnect") : t("storage.connect")}
            </button>
            <button type="button" role="menuitem" onClick={openForm}>
              {t("storage.configure")}
            </button>
          </div>
        ) : null}
      </div>
      )}

      <div
        className={`storage-s3-panel${formOpen ? " is-open" : ""}`}
        aria-hidden={!formOpen}
        inert={!formOpen ? true : undefined}
      >
        <div className="storage-s3-panel-inner">
    <form className="api-form storage-form" onSubmit={onSave}>
      <p className="storage-hint">{t("storage.hint")}</p>

      <div className="api-field">
        <label htmlFor="s3-url">{t("storage.bucketUrl")}</label>
        <input
          id="s3-url"
          type="url"
          value={settings.bucketUrl}
          onChange={(event) => updateBucketUrl(event.target.value)}
          autoComplete="off"
          required
        />
      </div>

      <div className="api-field">
        <label htmlFor="s3-bucket">{t("storage.bucket")}</label>
        <input
          id="s3-bucket"
          value={settings.bucket}
          onChange={(event) => update("bucket", event.target.value)}
          autoComplete="off"
          required
        />
      </div>

      <div className="api-field">
        <label htmlFor="s3-region">{t("storage.region")}</label>
        <input
          id="s3-region"
          value={settings.region}
          onChange={(event) => update("region", event.target.value)}
          autoComplete="off"
          required
        />
      </div>

      <div className="api-field">
        <label htmlFor="s3-access">{t("storage.accessKey")}</label>
        <SecretField
          id="s3-access"
          value={settings.accessKey}
          visible={showAccess}
          showLabel={t("storage.showKey")}
          hideLabel={t("storage.hideKey")}
          onChange={(value) => update("accessKey", value)}
          onToggle={() => setShowAccess((current) => !current)}
        />
      </div>

      <div className="api-field">
        <label htmlFor="s3-secret">{t("storage.secretKey")}</label>
        <SecretField
          id="s3-secret"
          value={settings.secretKey}
          visible={showSecret}
          showLabel={t("storage.showKey")}
          hideLabel={t("storage.hideKey")}
          onChange={(value) => update("secretKey", value)}
          onToggle={() => setShowSecret((current) => !current)}
        />
      </div>

      <div className="api-field">
        <label htmlFor="s3-prefix">{t("storage.prefix")}</label>
        <input
          id="s3-prefix"
          value={settings.prefix}
          onChange={(event) => update("prefix", event.target.value)}
          autoComplete="off"
        />
      </div>

      <label className="storage-toggle">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(event) => update("enabled", event.target.checked)}
        />
        <span>{t("storage.enabled")}</span>
      </label>

      <div className="api-actions">
        <button type="submit" disabled={busy}>
          {t("storage.save")}
        </button>
        <button type="button" disabled={busy} onClick={onTest}>
          {t("storage.test")}
        </button>
        <span className="storage-move">
          <button type="button" disabled={busy || !settings.enabled} onClick={onMove}>
            {t("storage.move")}
          </button>
          <span className="storage-help">
            <button type="button" className="storage-help-btn" aria-label={t("storage.moveHelp")}>
              ?
            </button>
            <span className="storage-help-tip" role="tooltip">
              {t("storage.moveHelp")}
            </span>
          </span>
        </span>
        {saved ? (
          <button type="button" className="is-danger" disabled={busy} onClick={onClear}>
            {t("storage.clear")}
          </button>
        ) : null}
      </div>

    </form>
      {message && <p className="api-ok">{message}</p>}
        </div>
      </div>
      {error && <p className="api-error">{error}</p>}
    </section>
    </div>
  );
}

function SecretField({
  id,
  value,
  visible,
  showLabel,
  hideLabel,
  onChange,
  onToggle,
}: {
  id: string;
  value: string;
  visible: boolean;
  showLabel: string;
  hideLabel: string;
  onChange: (value: string) => void;
  onToggle: () => void;
}) {
  return (
    <div className="storage-secret">
      <input
        id={id}
        type={visible ? "text" : "password"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      <button
        type="button"
        className="storage-secret-toggle"
        aria-label={visible ? hideLabel : showLabel}
        aria-pressed={visible}
        onClick={onToggle}
      >
        {visible ? <IconEyeOff /> : <IconEye />}
      </button>
    </div>
  );
}
