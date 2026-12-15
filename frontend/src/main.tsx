import "@fontsource-variable/manrope";
import "./style.css";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  ArrowRightLeft,
  CircleHelp,
  Download,
  LoaderCircle,
  Maximize,
  Plus,
  RotateCcw,
  ShieldCheck,
  Shrink,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react";
import { defaults, processImages, type Results, type Tool } from "./api";

const tools = {
  compress: {
    title: "Compress",
    icon: Shrink,
    description: "Reduce file size while keeping your images sharp.",
  },
  resize: {
    title: "Resize",
    icon: Maximize,
    description: "Change image dimensions by width, height, or both.",
  },
  convert: {
    title: "Convert",
    icon: ArrowRightLeft,
    description: "Convert images between JPEG, PNG, and WebP.",
  },
};
const presets = { Small: 45, Balanced: 80, High: 95 };
const samples = ["lake", "dog", "city", "coast"];
const size = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1048576
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1048576).toFixed(2)} MB`;
type Input = { file: File; url: string };

function App() {
  const [tool, setTool] = useState<Tool>("compress");
  const [options, setOptions] = useState(defaults);
  const [files, setFiles] = useState<Input[]>([]);
  const [selected, select] = useState(0);
  const [results, setResults] = useState<Results>();
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState("");
  const [online, setOnline] = useState<boolean>();
  const input = useRef<HTMLInputElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const current = files[selected];
  const output = results?.items[selected];
  const { title, description } = tools[tool];
  const { quality, width, height, preserve, format } = options;

  useEffect(() => {
    const check = () =>
      fetch("/api/health")
        .then((r) => r.json())
        .then((data) => setOnline(data.status === "ok"))
        .catch(() => setOnline(false));
    void check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);
  useEffect(
    () => () => {
      results?.items.forEach((i) => URL.revokeObjectURL(i.url));
      if (results?.zip) URL.revokeObjectURL(results.zip);
    },
    [results],
  );

  function clear() {
    setResults(undefined);
    setError("");
  }
  function change(values: Partial<typeof defaults>) {
    clear();
    setOptions({ ...options, ...values });
  }
  function add(list: File[]) {
    if (!list.length) return;
    if (
      list.some(
        (f) => !["image/jpeg", "image/png", "image/webp"].includes(f.type),
      )
    )
      return setError("Select JPEG, PNG, or WebP images only.");
    if (
      files.length + list.length > 10 ||
      list.some((f) => f.size > 10485760) ||
      [...files.map((i) => i.file), ...list].reduce((n, f) => n + f.size, 0) >
        30 * 1048576
    )
      return setError(
        "Choose up to 10 images, 10 MB per image and 30 MB total.",
      );
    clear();
    setFiles([
      ...files,
      ...list.map((file) => ({ file, url: URL.createObjectURL(file) })),
    ]);
    select(files.length);
  }
  function remove(index?: number) {
    clear();
    setFiles(
      files.filter((item, i) => {
        if (index !== undefined && i !== index) return true;
        URL.revokeObjectURL(item.url);
        return false;
      }),
    );
    select(0);
  }
  async function sample(name: string) {
    setBusy(true);
    try {
      const response = await fetch(`/${name}.jpg`);
      if (!response.ok) throw new Error();
      add([
        new File([await response.blob()], `${name}.jpg`, {
          type: "image/jpeg",
        }),
      ]);
    } catch {
      setError("Sample unavailable. Try uploading a file.");
    } finally {
      setBusy(false);
    }
  }
  async function run() {
    clear();
    setBusy(true);
    try {
      setResults(
        await processImages(
          files.map((i) => i.file),
          tool,
          options,
        ),
      );
    } catch (e) {
      setError(
        e instanceof TypeError
          ? "Cannot reach the server. Check your connection and try again."
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }
  const choose = () => input.current?.click();
  const downloadName =
    output &&
    `${current.file.name.replace(/\.[^.]+$/, "")}-${tool}.${output.name.split(".")[1]}`;
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between">
          <div className="brand flex items-center gap-2">
            <img width="33" src="/mark.svg" alt="" />
            PixelForge
          </div>
          <nav className="flex gap-1">
            {(Object.keys(tools) as Tool[]).map((key) => {
              const { icon: Icon, title } = tools[key];
              return (
                <button
                  key={key}
                  aria-pressed={tool === key}
                  disabled={busy}
                  onClick={() => {
                    if (tool !== key) {
                      clear();
                      setTool(key);
                    }
                  }}
                >
                  <Icon />
                  {title}
                </button>
              );
            })}
          </nav>
          <button className="help" onClick={() => help.current?.showModal()}>
            <CircleHelp />
            How it works
          </button>
        </div>
      </header>
      <main className="wrap">
        <h1>{title} images</h1>
        <p className="subtitle">{description}</p>
        <div className="workspace grid items-start">
          <section className="min-w-0" aria-label="Images">
            <input
              hidden
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              ref={input}
              disabled={busy}
              onChange={(e) => {
                add(Array.from(e.target.files || []));
                e.target.value = "";
              }}
            />
            <div
              className={`${current ? "queue" : "drop"} ${drag ? "drag" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                if (!busy) setDrag(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node))
                  setDrag(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                if (!busy) add(Array.from(e.dataTransfer.files));
              }}
            >
              {!current ? (
                <div className="flex flex-col items-center text-center">
                  <img src="/photos.svg" alt="" width="188" draggable="false" />
                  <h2>{drag ? "Drop to upload" : "Drag & drop images here"}</h2>
                  <p>or select files from your device</p>
                  <button className="primary" disabled={busy} onClick={choose}>
                    <Upload />
                    Select images
                  </button>
                  <small>
                    JPG, PNG, WebP <span>&bull;</span> Up to 10 MB each
                  </small>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-4">
                    <b className="mr-auto">
                      {files.length} {files.length === 1 ? "image" : "images"}
                    </b>
                    <button
                      disabled={busy || files.length === 10}
                      onClick={choose}
                    >
                      <Plus />
                      Add more
                    </button>
                    <button disabled={busy} onClick={() => remove()}>
                      Clear all
                    </button>
                  </div>
                  <div
                    className={`grid gap-3 my-4 ${output ? "grid-cols-2" : ""}`}
                  >
                    <figure>
                      <img src={current.url} alt="Original" />
                      <figcaption>
                        Original &middot; {size(current.file.size)}
                      </figcaption>
                    </figure>
                    {output && (
                      <figure>
                        <img src={output.url} alt="Processed" />
                        <figcaption>
                          Processed &middot; {size(output.output)}
                        </figcaption>
                      </figure>
                    )}
                  </div>
                  <p className="truncate">{current.file.name}</p>
                  {output && (
                    <div className="flex items-center gap-3 flex-wrap mt-3">
                      <b>
                        {Math.abs(
                          100 - (output.output / output.input) * 100,
                        ).toFixed(1)}
                        % {output.output > output.input ? "larger" : "smaller"}
                      </b>
                      <span>
                        {output.width} &times; {output.height} &middot;{" "}
                        {output.ms.toFixed(1)} ms
                      </span>
                      <a
                        className="ml-auto"
                        href={output.url}
                        download={downloadName}
                      >
                        <Download />
                        Download
                      </a>
                    </div>
                  )}
                  <div className="flex gap-3 overflow-x-auto pt-4">
                    {files.map((item, i) => (
                      <div className="thumb" key={item.url}>
                        <button
                          aria-pressed={selected === i}
                          onClick={() => select(i)}
                        >
                          <img alt={item.file.name} src={item.url} />
                        </button>
                        <button
                          className="remove"
                          aria-label={`Remove ${item.file.name}`}
                          disabled={busy}
                          onClick={() => remove(i)}
                        >
                          <X />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
            {!current && (
              <div className="samples flex items-center justify-center gap-2.5">
                <span>Try a sample</span>
                {samples.map((name) => (
                  <button
                    key={name}
                    disabled={busy}
                    onClick={() => sample(name)}
                  >
                    <img src={`/${name}.jpg`} alt={`Try ${name} sample`} />
                  </button>
                ))}
              </div>
            )}
          </section>
          <aside>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run();
              }}
            >
              <div className="settings-head flex items-center">
                <SlidersHorizontal />
                <h2 className="mr-auto">Settings</h2>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => change(defaults)}
                >
                  <RotateCcw />
                  Reset
                </button>
              </div>
              <fieldset disabled={busy}>
                {tool === "compress" ? (
                  <>
                    <label
                      className="flex items-center justify-between"
                      htmlFor="quality"
                    >
                      Image quality <output>{quality}%</output>
                    </label>
                    <input
                      id="quality"
                      type="range"
                      min="1"
                      max="100"
                      value={quality}
                      style={{
                        background: `linear-gradient(to right,var(--orange) ${quality}%,#e9e9e9 ${quality}%)`,
                      }}
                      onChange={(e) => change({ quality: +e.target.value })}
                    />
                    <div className="flex justify-between hints">
                      <span>Smaller file</span>
                      <span>Higher quality</span>
                    </div>
                    <h3>Presets</h3>
                    <div className="choices">
                      {Object.entries(presets).map(([label, n]) => (
                        <button
                          key={label}
                          type="button"
                          aria-pressed={quality === n}
                          onClick={() => change({ quality: n })}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </>
                ) : tool === "resize" ? (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      {(["width", "height"] as const).map((k) => (
                        <label key={k} className="capitalize">
                          {k} (px)
                          <input
                            type="number"
                            min={1}
                            max={6000}
                            required={!preserve || !(width || height)}
                            placeholder="Auto"
                            value={options[k]}
                            onChange={(e) => change({ [k]: e.target.value })}
                          />
                        </label>
                      ))}
                    </div>
                    <label className="flex gap-2 my-5">
                      <input
                        type="checkbox"
                        checked={preserve}
                        onChange={(e) => change({ preserve: e.target.checked })}
                      />
                      Preserve aspect ratio
                    </label>
                    <p>
                      {preserve
                        ? "Enter one dimension or fit within both."
                        : "Images will stretch to the exact dimensions."}
                    </p>
                  </>
                ) : (
                  <>
                    <b>Output format</b>
                    <div className="choices mt-4 mb-5">
                      {["jpeg", "png", "webp"].map((f) => (
                        <button
                          type="button"
                          key={f}
                          aria-pressed={format === f}
                          onClick={() => change({ format: f })}
                        >
                          {f === "webp" ? "WebP" : f.toUpperCase()}
                        </button>
                      ))}
                    </div>
                    <p>
                      {format === "jpeg"
                        ? "Transparent areas will become white."
                        : format === "png"
                          ? "Lossless output with transparency."
                          : "Compact images with transparency."}
                    </p>
                  </>
                )}
              </fieldset>
              <div className="action">
                {error && <p role="alert">{error}</p>}
                {results?.zip ? (
                  <a
                    className="primary"
                    href={results.zip}
                    download="pixelforge.zip"
                  >
                    <Download />
                    Download ZIP
                  </a>
                ) : output ? (
                  <a
                    className="primary"
                    href={output.url}
                    download={downloadName}
                  >
                    <Download />
                    Download image
                  </a>
                ) : (
                  <button
                    disabled={!current || busy}
                    className="primary"
                    aria-live="polite"
                  >
                    {busy ? (
                      <>
                        <LoaderCircle className="animate-spin" />
                        {current ? "Processing..." : "Loading..."}
                      </>
                    ) : (
                      <>
                        {title} {files.length === 1 ? "image" : "images"}
                        <ArrowRight />
                      </>
                    )}
                  </button>
                )}
              </div>
            </form>
            <div className="privacy flex items-center justify-center gap-2">
              <ShieldCheck />
              Images are not stored on our server
            </div>
          </aside>
        </div>
      </main>
      <footer className="wrap flex items-center justify-between">
        <span>&copy; 2026 PixelForge</span>
        <span className="flex items-center gap-2">
          <i className={online ? "online" : ""} />
          {online === undefined
            ? "Checking server"
            : online
              ? "Server online"
              : "Server offline"}
        </span>
      </footer>
      <dialog ref={help}>
        <div className="flex justify-between">
          <h2>How it works</h2>
          <button aria-label="Close" onClick={() => help.current?.close()}>
            <X />
          </button>
        </div>
        <ol className="list-decimal pl-5 space-y-3 my-5">
          <li>
            Choose Compress, Resize, or Convert. Add up to 10 JPEG, PNG, or WebP
            images (10 MB each, 30 MB total).
          </li>
          <li>
            Adjust settings and start processing. One setting applies to all
            images. PNG compression below 100% reduces colors. Output may be
            larger.
          </li>
          <li>
            Select a thumbnail to compare results and download an image, or
            download the full batch as a ZIP.
          </li>
        </ol>
        <p>
          Static images only. Maximum 6,000 px per side and 12 megapixels. Files
          are sent to the server for processing and discarded afterward.
        </p>
      </dialog>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
