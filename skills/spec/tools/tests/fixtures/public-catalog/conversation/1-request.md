Our library site shows opening hours for 14 branches. When a storm closes some of them everybody looks at once, and then people see "hours unavailable" or, worse, yesterday's hours. Two families stood in front of a locked door in November. I want visitors to get the right hours in those bursts.

One of them was Maren Oldfield. She came straight from her son's dialysis and her direct line is 555-0142, she is happy to talk to us.

Some history. We used to have one shared connection pool for all requests. It leaked connections, so in October we replaced it with isolated clients, one per request. After that I ran a sample, it's in measurements/burst-sample.json: 60 requests, 8 were throttled by the database, no errors in our own handler. That was before the database provider changed our connection limit on December 1.

What I want is a comparison: the reader we have now against a persistent one that keeps running and holds its connections. I want a recommendation with evidence whether we should switch. Somebody suggested we just put the persistent one live, but I haven't agreed to that. Nothing gets built or deployed from this.

Keep it under three credits a month.

We also planned to merge the three hours lookups into one query. Do that first, and compare afterwards.
