import { DESIGN_STUDIO_ROOT_PATH } from "@/lib/plugins/design-studio-registry";

const ECOMMERCE_STUDIO_ROOT = `${DESIGN_STUDIO_ROOT_PATH}/ecommerce`;

export function shouldShowEcommerceWelcome({ pathname, categorySlug, toolSlug, search, hash }: { pathname: string; categorySlug?: string; toolSlug?: string; search: string; hash: string }) {
    return pathname === ECOMMERCE_STUDIO_ROOT && !categorySlug && !toolSlug && !search && !hash;
}
