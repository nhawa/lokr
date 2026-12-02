# CV Upload: Confirm Storage and Scope

Your answers indicate `public/resumes` and `yes`. I need to confirm two security and scope details before implementation:

1. Should CV files truly be publicly web-accessible under `public/resumes`? _Default: No — use a private `storage/resumes` directory outside `public`, because CVs contain personal information._
2. By “yes”, do you want document-text extraction included in this task? _Default: No — upload and queue the file now; add the extraction worker as a separate feature._
