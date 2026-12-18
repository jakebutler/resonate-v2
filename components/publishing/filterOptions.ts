import { BRANDS, type ChannelId, type PostStatus } from "@/lib/domain";

export const brandOptions = BRANDS.map((brand) => ({
  id: brand.id,
  name: brand.name,
}));

export const platformOptions: Array<{ id: ChannelId; label: string }> = [
  { id: "linkedin", label: "LinkedIn" },
  { id: "linkedin-article", label: "LinkedIn article" },
  { id: "reddit", label: "Reddit" },
  { id: "corvo-blog", label: "Corvo Blog" },
  { id: "x", label: "X" },
  { id: "youtube", label: "YouTube" },
  { id: "instagram", label: "Instagram" },
  { id: "tiktok", label: "TikTok" },
];

export const statusOptions: Array<{ id: PostStatus; label: string }> = [
  { id: "draft", label: "Draft" },
  { id: "approved", label: "Approved" },
  { id: "scheduled", label: "Scheduled" },
  { id: "submitted", label: "Submitted (legacy)" },
  {id:"queued",label:"Queued"}, {id:"publishing",label:"Publishing"}, {id:"cancel-requested",label:"Cancel requested"}, {id:"cancelled",label:"Cancelled"}, {id:"removed",label:"Removed"}, {id:"provider-draft",label:"Provider draft"},
  { id: "published", label: "Published" },
  { id: "needs-review", label: "Needs Review" },
  { id: "failed", label: "Failed" },
  { id: "unavailable", label: "Unavailable" },
  { id: "pr-created", label: "PR Created" },
];

export const defaultBrands = brandOptions.map(option => option.id);

export const defaultPlatforms = platformOptions.map(option => option.id);

export const defaultStatuses = statusOptions.map(option => option.id)
  .filter(id => id !== "cancelled" && id !== "removed") as PostStatus[];
