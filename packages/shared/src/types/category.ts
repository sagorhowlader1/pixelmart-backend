export interface CategoryView {
  id: string;
  name: string;
  slug: string;
  description: string;
  active: boolean;
  productCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryListData {
  categories: CategoryView[];
}

export interface CategoryData {
  category: CategoryView;
}
