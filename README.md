# Spot Squad Cleanup Map

PROJECT: SpotLess – Complete Full-Stack Development



Tagline: Spot the Mess. Make it SpotLess.



I already have a frontend website for my project called SpotLess. I want you to transform it into a fully functional, responsive, full-stack web application.



IMPORTANT: If I provide existing HTML, CSS and JavaScript files or import my existing website, FIRST inspect the complete code. Preserve the existing design, layout, colour scheme, typography, sections, animations and mobile responsiveness. Do not redesign or replace my website unnecessarily.



Your main task is to build the backend and connect it to my existing frontend.



1. TECHNOLOGY STACK



Use:



- Frontend: Preserve my existing frontend wherever possible.

- Backend: Supabase.

- Database: Supabase PostgreSQL.

- Authentication: Supabase Authentication.

- Image Storage: Supabase Storage.

- Real-time updates: Supabase Realtime.

- Server-side logic: Supabase Edge Functions.

- Maps: Leaflet with OpenStreetMap or another suitable map provider.

- Geolocation: Browser GPS API.



Use secure and maintainable code.



2. USER AUTHENTICATION



Create three user roles:



1. Citizen

2. Volunteer

3. Admin



Features:



- User registration.

- Login and logout.

- Forgot password.

- Email verification.

- User profile.

- Profile editing.

- Role-based access.

- Secure authentication.



Citizens should be able to report garbage locations.



Volunteers should be able to discover and accept cleanup tasks.



Admins should be able to manage the entire platform.



3. SPOT & SNAP – GARBAGE REPORTING



Create a fully functional garbage reporting system.



Requirements:



- Open the mobile camera directly.

- Allow users to capture a live photograph.

- Do not allow gallery uploads for new reports.

- Capture GPS coordinates automatically.

- Save the date and time of reporting.

- Allow users to select garbage categories:

  - Plastic Waste

  - General Waste

  - Organic Waste

  - Construction Waste

  - Other



Save the following information in the database:



- Report ID

- User ID

- Image URL

- Latitude

- Longitude

- Address, if available

- Garbage category

- Description

- Timestamp

- Current status



Allow users to track their submitted reports.



Validate camera capture and location permissions properly. Never pretend to have verified GPS coordinates if location access is unavailable.



4. MAP & MATCH – VOLUNTEER MATCHING



Create an interactive EcoMap.



Display garbage locations using four different colour-coded markers:



- RED: Active garbage spots.

- ORANGE: Volunteers assigned.

- BLUE: Cleanup in progress.

- GREEN: Successfully cleaned spots.



Requirements:



- Display garbage reports on the map.

- Show the report location.

- Show garbage category and report details.

- Show cleanup status.

- Allow volunteers to view nearby tasks.

- Automatically identify volunteers within a 2–3 km radius of a reported garbage location.

- Send notifications to nearby volunteers.

- Allow volunteers to accept or reject tasks.



Use location-based database queries for accurate distance calculations.



Do not expose users' private location histories.



5. TASK MANAGEMENT



Create a complete task management system.



Workflow:



1. Citizen reports a garbage spot.

2. System saves the report.

3. Nearby volunteers receive notifications.

4. Volunteer accepts the task.

5. Report status changes to Assigned.

6. Volunteer starts cleaning.

7. Report status changes to In Progress.

8. Volunteer completes the cleanup.

9. Volunteer captures an after-cleaning photograph.

10. System verifies the completion.

11. Report status changes to Resolved.

12. EcoMap updates automatically.



Prevent multiple volunteers from unintentionally claiming the same task.



6. RESOLVE & VERIFY



This is one of the most important features.



Create a before-and-after verification system.



Requirements:



- Before photograph is captured when reporting garbage.

- After photograph must be captured using the live camera.

- Capture GPS coordinates and timestamp again.

- Compare the before and after GPS coordinates.

- Require the after photograph to be taken within a configurable location tolerance.

- Compare the before and after images.

- Allow admin review if automatic verification is uncertain.

- Only award Civic Credits after successful verification.



Never automatically mark a task as completed simply because a photograph was uploaded.



7. CIVIC CREDITS & REWARDS



Create a points-based volunteer reward system.



Suggested points:



- Completing a verified cleanup: 50 points.

- Completing 5 cleanups: Bonus 100 points.

- Completing 10 cleanups: Bonus 250 points.



Features:



- Individual volunteer points.

- Total completed cleanups.

- Volunteer ranking.

- Monthly leaderboard.

- Achievement badges.

- Volunteer participation history.



Prevent duplicate rewards for the same cleanup.



8. VOLUNTEER DASHBOARD



Create a dashboard containing:



- Total completed cleanups.

- Available nearby tasks.

- Accepted tasks.

- Tasks in progress.

- Earned Civic Credits.

- Volunteer ranking.

- Recent activity.

- Achievement badges.



9. CITIZEN DASHBOARD



Create a citizen dashboard containing:



- Total reports submitted.

- Active reports.

- Reports assigned to volunteers.

- Successfully resolved reports.

- Report history.

- Current status of every report.



10. ADMIN DASHBOARD



Create an admin dashboard with:



- Total registered users.

- Total volunteers.

- Total garbage reports.

- Active garbage spots.

- Completed cleanups.

- Pending verification requests.

- Volunteer activity.

- User management.

- Report management.

- Report approval and rejection.

- Ability to suspend fraudulent accounts.

- Analytics and statistics.



Admins should have access to all necessary management functions.



11. ENVIRONMENTAL IMPACT TRACKING



Create a sustainability impact section.



Track:



- Total cleanup activities.

- Estimated waste collected in kilograms.

- Plastic waste collected.

- General waste collected.

- Number of participating volunteers.

- Number of successfully cleaned locations.



Display the information using charts and statistics.



Clearly label estimated environmental impact figures. Do not invent actual data.



12. NOTIFICATION SYSTEM



Create notifications for:



- New nearby cleanup tasks.

- Task acceptance.

- Task assignment.

- Cleanup completion.

- Verification approval.

- Verification rejection.

- Civic Credits earned.



Use in-app notifications first. Design the system so email or push notifications can be added later.



13. DATABASE STRUCTURE



Create the required Supabase database tables:



1. profiles

2. reports

3. volunteer_tasks

4. task_assignments

5. cleanup_verifications

6. civic_credits

7. achievements

8. notifications

9. admin_activity



Create proper relationships, foreign keys, indexes and timestamps.



Use PostGIS or an appropriate geographic approach for location-based searches.



14. SECURITY



Implement:



- Supabase Row Level Security (RLS).

- Role-based authorization.

- Secure image storage.

- Server-side validation.

- Protected admin routes.

- Secure Civic Credits transactions.

- Prevention of duplicate reports and rewards where appropriate.

- Input validation.

- Protection against unauthorized database access.



Never expose Supabase service-role keys or secret API keys in frontend code.



15. MOBILE RESPONSIVENESS



My website is primarily intended for mobile users.



Ensure:



- Responsive mobile layout.

- Camera access works on supported mobile browsers.

- GPS permission handling.

- Easy-to-use buttons.

- Mobile-friendly dashboards.

- Fast loading.

- Proper navigation on smaller screens.



Camera and GPS features should be tested on HTTPS.



16. FINAL DEVELOPMENT INSTRUCTIONS



Build the project in stages.



Stage 1: Inspect my existing website and connect Supabase.



Stage 2: Create database tables, relationships and security policies.



Stage 3: Implement authentication and user roles.



Stage 4: Implement Spot & Snap reporting.



Stage 5: Implement EcoMap and nearby volunteer matching.



Stage 6: Implement task management and notifications.



Stage 7: Implement Resolve & Verify.



Stage 8: Implement Civic Credits and leaderboards.



Stage 9: Implement admin and user dashboards.



Stage 10: Test the complete application on desktop and mobile.



IMPORTANT:



- Do not just create a visual demonstration.

- Do not use fake buttons or non-functional forms.

- Connect all features to the actual database.

- Do not replace existing website sections unnecessarily.

- Do not use sample data as real statistics.

- Clearly identify any feature that requires an external API or additional configuration.

- If something cannot be completed automatically, explain what setup or credentials are required.

- Test every major workflow before declaring the application complete.



FINAL GOAL:



I want SpotLess to become a real, working civic engagement platform where citizens report garbage spots, nearby volunteers receive tasks, volunteers clean those locations, before-and-after photographs are verified, and Civic Credits are awarded automatically.



Build this as a functional full-stack application, not just a frontend prototype.

I have limited Lovable credits.



I want you to work efficiently and avoid unnecessary credit consumption.



Instructions:



1. Do not rebuild my existing SpotLess website.

2. Do not change the existing design unless necessary.

3. Do not recreate my Supabase database, authentication, storage or security policies.

4. Inspect the existing code before making changes.

5. Identify existing components that can be reused.

6. Fix existing errors instead of rewriting working code.

7. Work on one feature at a time.

8. Avoid unnecessary dependencies.

9. Do not generate duplicate components or database tables.

10. Before making large changes, explain what needs to be changed.



Start by fixing the current build error. After that, wait for my next instruction before implementing another feature.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/e6c5def2-3dc2-42b0-84f3-0481bf33a48c).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
