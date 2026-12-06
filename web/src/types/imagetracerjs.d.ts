declare module "imagetracerjs" {
    const ImageTracer: {
        imagedataToSVG: (imgd: ImageData, options?: Record<string, unknown> | string) => string;
        getImgdata: (canvas: HTMLCanvasElement) => ImageData;
        checkoptions: (options?: Record<string, unknown> | string) => Record<string, unknown>;
    };
    export default ImageTracer;
}
