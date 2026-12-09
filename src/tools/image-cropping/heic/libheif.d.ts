declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  interface HeifImage {
    get_width(): number;
    get_height(): number;
    display(
      target: { data: Uint8ClampedArray; width: number; height: number },
      done: (result: { data: Uint8ClampedArray } | null) => void,
    ): void;
  }
  interface Libheif {
    HeifDecoder: new () => { decode(data: ArrayBuffer | Uint8Array): HeifImage[] };
  }
  const factory: () => Promise<Libheif>;
  export default factory;
}
