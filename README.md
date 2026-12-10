# DishGenie

Track what’s in your fridge, plan meals for the week, and turn your plan into a shopping list. Generate recipes with Google Gemini using your ingredients and dietary preferences, then save the recipes you want to keep.

## Lidl promotion import

**Lista zakupów → Pobierz promocje** → current nationwide Lidl leaflet → selected offers for your shopping date with clear prices, quantities, validity dates and supported terms → **Otwórz gazetkę źródłową** opens the edition.

The leaflet importer runs without Gemini and skips regional offers and offers with unclear or unsupported terms. The Biedronka catalogue uses manually reviewed offers. [Lidl importer setup and limits](scripts/offers/README.md).

Access to catalogue offers requires signing in. Administrators can switch off access for regular accounts under **Promocje z gazetek → Udostępniaj promocje użytkownikom** and retain access themselves. Regular users can still plan meals and enter private prices.

## Features

- Plan 1–7 days of lunches and dinners, adjust servings, and create a shopping list with fridge quantities deducted. Compare whole-package basket estimates for Lidl and Biedronka with missing prices flagged.
- Track ingredient quantities and expiry dates. Matching fridge entries are merged automatically.
- Search and filter recipes by ingredient, cuisine, meal type and preparation time. Guests can browse the 10 latest public recipes.
- Manage recipes and dietary preferences in Polish or English. Administrators manage users and recipes.

## 🛠️ Technology Stack

### Frontend

- **React 19** with TypeScript
- **React Router 7** for navigation
- **Tailwind CSS 4** for styling
- **Vite 6** for build tooling
- **Axios** for API communication
- **React Hook Form + Yup** for form validation
- **Vitest + Testing Library** for testing

### Backend

- **Spring Boot 4.1.2** (Java 17, Gradle 8.14.6)
- **Spring Security** with JWT authentication
- **Spring Data JPA** with Hibernate
- **PostgreSQL** database
- **Flyway** for database migrations
- **MapStruct** for object mapping
- **Lombok** for boilerplate reduction
- **Google Gemini AI** integration

### DevOps & Infrastructure

- **Docker** & **Docker Compose** for containerization
- **Dokploy** as the primary production deployment platform
- **GitHub Actions** Docker CI workflow for image validation/build

## 📁 Project Structure

```
recipeAi/
├── backendApi/              # Spring Boot backend
│   ├── src/
│   │   ├── main/
│   │   │   ├── java/org/jakub/backendapi/
│   │   │   │   ├── config/          # Security, CORS, JWT config
│   │   │   │   ├── controllers/     # REST API endpoints
│   │   │   │   ├── dto/             # Data Transfer Objects
│   │   │   │   ├── entities/        # JPA entities
│   │   │   │   ├── exceptions/      # Custom exceptions
│   │   │   │   ├── mappers/         # MapStruct mappers
│   │   │   │   ├── repositories/    # JPA repositories
│   │   │   │   └── services/        # Business logic
│   │   │   └── resources/
│   │   │       ├── application.yml           # Development config
│   │   │       ├── application-prod.yml      # Production config
│   │   │       └── db/migration/            # Flyway migrations
│   │   └── test/                    # Unit & integration tests
│   ├── build.gradle                 # Gradle build config
│   └── Dockerfile                   # Backend container config
│
├── frontend/recipeai/       # React frontend
│   ├── src/
│   │   ├── components/      # Reusable UI components
│   │   ├── context/         # React Context providers
│   │   ├── lib/             # Utility functions
│   │   ├── pages/           # Page components
│   │   ├── App.tsx          # Main app component
│   │   └── main.tsx         # Entry point
│   ├── tests/               # Component tests
│   ├── package.json         # NPM dependencies
│   ├── vite.config.ts       # Vite configuration
│   ├── Dockerfile           # Frontend container config
│   └── nginx.conf.template  # Nginx config for SPA
│
├── docs/                    # Deployment runbooks and env presets
│   ├── DOKPLOY_DEPLOYMENT.md
│   └── DOKPLOY_ENV_PRESETS.md
│
├── docker-compose.yml       # Multi-container orchestration
├── .env.example             # Copy-ready environment template
└── .github/workflows/       # CI pipelines
```

## Local development

Use JDK 17, Node.js 24 and npm. Run the backend and frontend in separate terminals from the repository root. The backend uses an in-memory H2 database, which resets when it stops.

```bash
cd backendApi
SERVER_ADDRESS=127.0.0.1 SERVER_SERVLET_CONTEXT_PATH=/api \
  JWT_SECRET_KEY=local-development-secret-at-least-32-characters ./gradlew bootRun
```

```bash
cd frontend/recipeai
npm ci
VITE_API_URL=/api/ RECIPEAI_DEV_API_PROXY=http://127.0.0.1:8080 npm run dev -- --host localhost
```

Open the app at [http://localhost:5173](http://localhost:5173). To check the frontend’s API connection, open [the local recipe endpoint](http://localhost:5173/api/getAllRecipes). Its `content` array is empty on a fresh database.

To generate recipes, set `GEMINI_API_KEY` before starting the backend. To try the leaflet import, follow the Python setup and enable it as described in the [importer guide](scripts/offers/README.md).

## 📊 Database Schema

### Main Entities

- **User**: User accounts with authentication

  - Fields: id, email, password, role (USER/ADMIN)
  - Relationships: UserPreferences, Recipes, FridgeIngredients

- **Recipe**: Recipe information

  - Fields: id, name, description, instructions, timeToPrepare
  - Relationships: RecipeIngredients, User

- **FridgeIngredient**: User's fridge inventory

  - Fields: id, name, amount, unit, category, expirationDate
  - Relationships: User

- **UserPreferences**: Dietary preferences

  - Fields: id, diet (VEGAN, VEGETARIAN, etc.), dislikedIngredients
  - Relationships: User

- **RecipeIngredient**: Ingredients in recipes with quantities

  - Relationships: Recipe, Ingredient

- **Ingredient**: Master ingredient list

## 🔌 API Endpoints

### Authentication

- `POST /auth/login` - User login
- `POST /auth/register` - User registration

### Recipes

- `GET /getAllRecipes` - Get recipes (guests receive the 10 latest public recipes)
- `GET /getRecipe/{id}` - Get recipe by ID
- `GET /searchRecipes/{searchTerm}` - Search recipes
- `POST /addRecipe` - Create new recipe
- `POST /generateRecipe` - AI-generate recipe
- `POST /updateRecipe/{id}` - Update recipe
- `DELETE /deleteRecipe/{id}` - Delete recipe
- `GET /getUserRecipes/{userId}` - Get a user's recipes; only the owner or an admin can access this collection

### Fridge Management

- `GET /getFridgeIngredients` - Get user's fridge items
- `POST /addFridgeIngredient` - Add ingredient to fridge; duplicates with the same normalized name, unit, and expiration date are merged
- `POST /updateFridgeIngredient/{id}` - Update a fridge item's displayed fields; duplicates with the same normalized name, unit, and expiration date are merged
- `DELETE /deleteFridgeIngredient/{id}` - Remove ingredient

### User Preferences

- `GET /preferences/user/getPreferences` - Get user preferences
- `POST /preferences/user/changeDiet` - Update diet preference
- `POST /preferences/user/addDislikedIngredient` - Add disliked ingredient
- `POST /preferences/user/removeDislikedIngredient` - Remove disliked ingredient
- `GET /preferences/user/getDiets` - Get available diets

### Admin

- `GET /admin/users` - Get all users
- `GET /admin/users/{id}` - Get user by ID
- `PUT /admin/users/{id}/role` - Update user role
- `PUT /admin/users/{id}/plan` - Update user subscription plan (body: `{ "plan": "FREE" }` or `{ "plan": "PAID" }`)
- `POST /admin/users/delete/{id}` - Delete user
- `PUT /admin/recipes/{id}` - Update any recipe
- `POST /admin/deleteRecipe/{id}` - Delete any recipe

## 🔒 Security

- **JWT Authentication**: Stateless token-based authentication
- **Password Encryption**: BCrypt password hashing
- **Password Recovery**: Hashed, time-limited, single-use reset tokens and account-enumeration-safe responses
- **Shared Rate Limits**: Database-backed request buckets work consistently across backend replicas
- **Atomic Usage Limits**: Recipe-generation quota is reserved transactionally before calling the AI provider and released if generation fails
- **CORS Configuration**: Configurable allowed origins
- **Role-Based Access Control**: User and Admin roles
- **SQL Injection Prevention**: JPA with parameterized queries
- **XSS Protection**: React's built-in XSS protection

## Deployment with Compose and Dokploy

The deployment [Compose file](docker-compose.yml) pulls prebuilt `BACKEND_IMAGE` and `FRONTEND_IMAGE` images and starts PostgreSQL. See the [Dokploy runbook](docs/DOKPLOY_DEPLOYMENT.md) for registry setup, environment variables, routing and deployment checks.

## 🧪 Testing

### Backend Tests

```bash
cd backendApi
./gradlew test
```

Run the backend suite with JDK 17. The PostgreSQL migration tests use Testcontainers and require a running Docker daemon.

### Frontend Tests

```bash
cd frontend/recipeai
npm test -- --run         # Run tests once
npm run test -- --watch   # Watch mode
npm run test -- --ui      # UI mode
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

## 👥 Authors

- Jakub - Initial work

## 🙏 Acknowledgments

- Google Gemini AI for recipe generation
- Spring Boot community
- React community
- All open-source contributors

**Built with ❤️ using Spring Boot, React, and AI**
