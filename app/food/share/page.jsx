import FoodView from "../../../components/food/FoodView";
import "../../../css/food.css";

export const metadata = {
  title: "分享食签 · 今日食签",
  robots: { index: false, follow: false },
};
export default function Page() {
  return <FoodView page="share" />;
}
