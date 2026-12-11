import { Link, useParams } from "react-router-dom";
import { getFeaturedRecipe } from "../lib/featuredRecipes";
import { recipePrimary } from '../components/RecipeActions';
import RecipeReader from '../components/RecipeReader';
import { useLanguage } from "../context/languageContext";

const FeaturedRecipePage = () => {
  const { slug } = useParams();
  const recipe = getFeaturedRecipe(slug);
  const { t } = useLanguage();

  if (!recipe) {
    return (
      <section className="mx-auto max-w-2xl px-5 py-16 text-center md:px-8">
        <h1 className="text-3xl font-bold text-text">{t("Recipe not found")}</h1>
        <p className="mt-3 text-sm leading-6 text-text/65">
          {t("This featured Dish Genie recipe does not exist or has moved.")}
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex rounded-full bg-accent px-4 py-2 text-sm font-semibold text-text transition-colors hover:bg-accent/90"
        >
          {t("Back to home")}
        </Link>
      </section>
    );
  }

  return (
    <div className="mobile-page-enter min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
        <Link
          to="/"
          className="mb-5 inline-flex text-sm font-semibold text-text/55 hover:text-accent"
        >
          {t("Back to home")}
        </Link>

        <RecipeReader recipe={{ ...recipe, title: t(recipe.name), name: t(recipe.name), description: t(recipe.description),
          ingredients: recipe.ingredients.map(item => ({ ...item, name: t(item.name), unit: t(item.unit) })),
          instructions: recipe.instructions.map(step => t(step)) }} primary={<Link to="/" className={recipePrimary}>{t("Generate my own recipe")}</Link>} />

      </div>
    </div>
  );
};

export default FeaturedRecipePage;
